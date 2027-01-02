//! 曲フォルダ。読むだけで、書き込みはしない
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use std::{fs, io};

use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use shadow_core::files::write_whole;
use tauri::http::{Response, StatusCode};
use tauri::{State, WebviewWindow};

use crate::movies::{Movies, mark_used, old_movies};
use crate::{Done, text};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Folder {
    id: u32,
    path: PathBuf,
}

pub struct Songs {
    file: PathBuf,
    folders: Mutex<Vec<Folder>>,
    movies: Arc<Movies>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    path: String,
    size: u64,
    modified_ms: u64,
}

fn is_chart(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, e)| ["bms", "bme", "bml"].iter().any(|x| e.eq_ignore_ascii_case(x)))
}

/// 中のフォルダで読めないものがあっても、ほかは続ける。リンクの先へは行かない（輪になっていることがある）
fn walk(at: &Path, inside: &str, found: &mut Vec<Found>, movies: &mut Vec<PathBuf>) -> io::Result<()> {
    let mut names = Vec::new();
    for entry in fs::read_dir(at)?.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if kind.is_dir() {
            let _ = walk(&entry.path(), &format!("{inside}{name}/"), found, movies);
        } else if !kind.is_file() {
        } else if !is_chart(name) {
            names.push(name.to_string());
        } else if let Ok(meta) = entry.metadata() {
            let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok());
            found.push(Found { path: format!("{inside}{name}"), size: meta.len(), modified_ms: modified.map_or(0, |d| d.as_millis() as u64) });
        }
    }
    movies.extend(old_movies(&names).map(|n| at.join(n)));
    Ok(())
}

impl Songs {
    pub fn open(data: &Path, movies: Arc<Movies>) -> Self {
        let file = data.join("song-folders.json");
        let folders = fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Self { file, folders: Mutex::new(folders), movies }
    }

    fn change<T>(&self, run: impl FnOnce(&mut Vec<Folder>) -> T) -> Done<T> {
        let mut folders = self.folders.lock().map_err(text)?;
        let result = run(&mut folders);
        write_whole(&self.file, &serde_json::to_vec(&*folders).map_err(text)?).map_err(text)?;
        Ok(result)
    }

    /// 同じフォルダを2回選んでも、1つのまま
    fn add(&self, path: PathBuf) -> Done<Folder> {
        self.change(|folders| {
            folders.iter().find(|f| f.path == path).cloned().unwrap_or_else(|| {
                let folder = Folder { id: folders.iter().map(|f| f.id).max().unwrap_or(0) + 1, path };
                folders.push(folder.clone());
                folder
            })
        })
    }

    /// 登録したフォルダの中の場所。外は指せない
    fn locate(&self, id: u32, inside: &str) -> Option<PathBuf> {
        let folders = self.folders.lock().ok()?;
        let root = &folders.iter().find(|f| f.id == id)?.path;
        let safe = inside.split('/').all(|p| p != ".." && !p.contains(['\\', ':']));
        safe.then(|| root.join(inside))
    }

    fn scan(&self, id: u32) -> Option<Vec<Found>> {
        let (mut found, mut old) = (Vec::new(), Vec::new());
        walk(&self.locate(id, "")?, "", &mut found, &mut old).ok()?;
        self.movies.ask(old, false);
        Some(found)
    }

    /// 1つの場所にあるファイルの名前。変換の済んだ旧い映像は、mp4 の名前でも渡す。まだなら、先に変換させる。
    /// 待っても変わらない旧い映像は、渡さない。残っていれば、画面は変換を待てばよいと分かる
    fn names(&self, id: u32, folder: &str) -> Vec<String> {
        let Some(at) = self.locate(id, folder) else { return Vec::new() };
        let files = fs::read_dir(&at).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file()));
        let mut names: Vec<String> = files.filter_map(|e| e.file_name().into_string().ok()).collect();
        let (ready, waiting): (Vec<_>, Vec<_>) = old_movies(&names).cloned().partition(|n| self.movies.ready(&at.join(n)).is_some());
        self.movies.ask(waiting.iter().map(|n| at.join(n)).collect(), true);
        names.retain(|n| !waiting.contains(n) || !self.movies.hopeless(&at.join(n)));
        names.extend(ready.iter().filter_map(|n| Some(format!("{}.mp4", n.rsplit_once('.')?.0))));
        names
    }

    /// `<名前>.mp4` がなく、同じ名前の旧い映像があれば、変換したものを読む
    fn converted(&self, at: &Path) -> Option<Vec<u8>> {
        let stem = at.file_name()?.to_str()?.strip_suffix(".mp4")?;
        let names: Vec<String> = fs::read_dir(at.parent()?).ok()?.flatten().filter_map(|e| e.file_name().into_string().ok()).collect();
        let kept = old_movies(&names)
            .filter(|n| n.rsplit_once('.').is_some_and(|(s, _)| s == stem))
            .find_map(|n| self.movies.ready(&at.with_file_name(n)))?;
        mark_used(&kept);
        fs::read(kept).ok()
    }

    /// `http://songs.localhost/<番号>/<場所>` の中身
    pub fn serve(&self, path: &str) -> Response<Vec<u8>> {
        let bytes = || {
            let path = percent_decode_str(path.trim_start_matches('/')).decode_utf8().ok()?;
            let (id, inside) = path.split_once('/')?;
            let at = self.locate(id.parse().ok()?, inside)?;
            fs::read(&at).ok().or_else(|| self.converted(&at))
        };
        let mut response = Response::new(Vec::new());
        response.headers_mut().insert("access-control-allow-origin", "*".parse().expect("決まった文字"));
        match bytes() {
            Some(bytes) => *response.body_mut() = bytes,
            None => *response.status_mut() = StatusCode::NOT_FOUND,
        }
        response
    }
}

#[tauri::command]
pub fn song_folders(songs: State<Songs>) -> Done<Vec<Folder>> {
    Ok(songs.folders.lock().map_err(text)?.clone())
}

#[tauri::command(async)]
pub fn song_folder_pick(window: WebviewWindow, songs: State<Songs>) -> Done<Option<Folder>> {
    let picked = rfd::FileDialog::new().set_parent(&window).set_title("BMS のフォルダを選ぶ").pick_folder();
    picked.map(|path| songs.add(path)).transpose()
}

#[tauri::command]
pub fn song_folder_forget(songs: State<Songs>, id: u32) -> Done {
    songs.change(|folders| folders.retain(|f| f.id != id))
}

#[tauri::command(async)]
pub fn song_scan(songs: State<Songs>, id: u32) -> Option<Vec<Found>> {
    songs.scan(id)
}

#[tauri::command(async)]
pub fn song_names(songs: State<Songs>, id: u32, folder: &str) -> Vec<String> {
    songs.names(id, folder)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::movies::Room;

    #[test]
    fn folders_are_remembered_and_only_their_inside_is_readable() {
        let base = std::env::temp_dir().join(format!("shadow-songs-{}", std::process::id()));
        let root = base.join("曲");
        fs::create_dir_all(root.join("A 100%").join("sound")).unwrap();
        fs::write(root.join("A 100%").join("譜面 #1.BMS"), b"x").unwrap();
        fs::write(root.join("A 100%").join("a.wav"), b"wav").unwrap();
        fs::write(base.join("外.bms"), b"secret").unwrap();
        let songs = Songs::open(&base.join("data"), Movies::open(&base.join("data"), base.join("ない.exe"), Room::from_env()));
        let folder = songs.add(root.clone()).unwrap();
        assert_eq!(songs.add(root.clone()).unwrap(), folder);
        let gone = songs.add(base.join("ない")).unwrap();
        let songs = Songs::open(&base.join("data"), Movies::open(&base.join("data"), base.join("ない.exe"), Room::from_env()));
        assert_eq!(*songs.folders.lock().unwrap(), [folder, gone]);

        let found = songs.scan(1).unwrap();
        assert_eq!(found.iter().map(|f| (f.path.as_str(), f.size)).collect::<Vec<_>>(), [("A 100%/譜面 #1.BMS", 1)]);
        assert!(songs.scan(2).is_none() && songs.scan(9).is_none());
        assert_eq!(songs.serve("/1/A%20100%25/%E8%AD%9C%E9%9D%A2%20%231.BMS").body(), b"x");
        for bad in ["/1/../外.bms", "/1/%2e%2e/%E5%A4%96.bms", "/1/A%5c..%5c..%5cb", "/1/C:/x", "/2/a", "/x"] {
            assert_eq!(songs.serve(bad).status(), StatusCode::NOT_FOUND, "{bad}");
        }
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn a_converted_movie_looks_like_an_mp4_next_to_the_old_one() {
        let base = std::env::temp_dir().join(format!("shadow-songs-movie-{}", std::process::id()));
        let song = base.join("曲").join("A");
        fs::create_dir_all(&song).unwrap();
        fs::write(song.join("Bga.MPG"), b"old").unwrap();
        let movies = Movies::open(&base, base.join("ない.exe"), Room::from_env());
        let songs = Songs::open(&base, movies.clone());
        songs.add(base.join("曲")).unwrap();
        // 変える部品がないので、待たせない
        assert!(songs.names(1, "A/").is_empty());
        assert_eq!(songs.serve("/1/A/Bga.mp4").status(), StatusCode::NOT_FOUND);
        movies.pretend(&song.join("Bga.MPG"), b"new");
        assert_eq!(songs.names(1, "A/"), ["Bga.MPG", "Bga.mp4"]);
        assert_eq!(songs.serve("/1/A/Bga.mp4").body(), b"new");
        assert_eq!(songs.serve("/1/A/other.mp4").status(), StatusCode::NOT_FOUND);
        fs::remove_dir_all(base).unwrap();
    }
}
