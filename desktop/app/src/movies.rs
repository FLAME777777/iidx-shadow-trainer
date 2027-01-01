//! 画面で再生できない旧い映像（mpg・wmv・avi）を、同梱の ffmpeg で mp4 に変えて、控えておく（MED-005）。
//! 元のファイルには触らない。遊んでいる間は、変換しない
use std::collections::{HashSet, VecDeque};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use shadow_core::helper::{Ended, free_bytes, run};
use tauri::State;
use tauri::ipc::{InvokeBody, Request, Response};

use crate::{Done, text};

/// 変え方を変えたら上げる。前の控えは使われなくなり、古いものから消える
const METHOD: u32 = 1;
const OLD: [&str; 4] = ["mpg", "mpeg", "wmv", "avi"];
const PLAYABLE: [&str; 4] = ["mp4", "webm", "m4v", "ogv"];
const GB: u64 = 1024 * 1024 * 1024;
const MAX_KEPT: u64 = 20 * GB;
/// 機器の空きは、ここまでは残す
const MIN_FREE: u64 = 5 * GB;
const TIME_LIMIT: Duration = Duration::from_secs(600);
const MEMORY: usize = 1536 * 1024 * 1024;

fn split(name: &str) -> (&str, &str) {
    name.rsplit_once('.').unwrap_or((name, ""))
}
fn has(list: &[&str], name: &str) -> bool {
    list.iter().any(|e| split(name).1.eq_ignore_ascii_case(e))
}

/// 1つのフォルダのファイル名から、変換の要る映像を選ぶ。同じ名前の再生できる映像があれば、要らない
pub fn old_movies(names: &[String]) -> impl Iterator<Item = &String> {
    let playable = |stem: &str| names.iter().any(|n| has(&PLAYABLE, n) && split(n).0.eq_ignore_ascii_case(stem));
    names.iter().filter(move |n| has(&OLD, n) && !playable(split(n).0))
}

struct Item {
    source: PathBuf,
    /// 同じファイルでも、場所の書き方は頼む所によって違うので、これで見分ける
    key: String,
    /// 選曲で選んだもの。裏で順に変えるものより先で、古い控えを消してでも変える
    chosen: bool,
}

#[derive(Default)]
struct Work {
    queue: VecDeque<Item>,
    /// 変換しているもの
    now: Option<String>,
    playing: bool,
    /// 映像を出さない設定では、変えない
    wanted: bool,
    kept: u64,
}

#[derive(Serialize)]
pub struct Left {
    left: usize,
    bytes: u64,
}

pub struct Movies {
    dir: PathBuf,
    tool: PathBuf,
    work: Mutex<Work>,
    changed: Condvar,
    /// 変換は、いつも1つずつ
    one: Mutex<()>,
}

fn hold<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

/// 控えの名前。場所・大きさ・更新日時のどれかが変われば、別のものになる。場所の区切りは、呼ぶ所によって / と \ が混ざる
fn key(source: &Path) -> Option<String> {
    let meta = fs::metadata(source).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
    let what = format!("{METHOD}|{}|{modified}|{}", meta.len(), source.to_str()?.to_lowercase().replace('/', "\\"));
    // FNV-1a（128ビット）
    let hash = what
        .bytes()
        .fold(0x6c62_272e_07bb_0142_62b8_2175_6295_c58d_u128, |h, b| (h ^ u128::from(b)).wrapping_mul(0x0000_0000_0100_0000_0000_0000_0000_013b));
    Some(format!("{hash:032x}"))
}

impl Movies {
    /// tool がなければ、何も変えない
    pub fn open(data: &Path, tool: PathBuf) -> Arc<Self> {
        let dir = data.join("movies");
        let mut kept = 0;
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = entry.file_name();
            if name.to_str().is_some_and(|n| n.ends_with(".mp4") || n.ends_with(".none")) {
                kept += entry.metadata().map_or(0, |m| m.len());
            } else {
                // 途中で終わった残り
                let _ = fs::remove_file(entry.path());
            }
        }
        Arc::new(Self { dir, tool, work: Mutex::new(Work { kept, ..Work::default() }), changed: Condvar::new(), one: Mutex::new(()) })
    }

    pub fn start(self: &Arc<Self>) {
        if self.tool.is_file() {
            let me = self.clone();
            std::thread::spawn(move || me.work_through());
        }
    }

    /// 変え終わったことにする
    #[cfg(test)]
    pub fn pretend(&self, source: &Path, body: &[u8]) {
        fs::create_dir_all(&self.dir).unwrap();
        fs::write(self.dir.join(key(source).unwrap() + ".mp4"), body).unwrap();
    }

    /// 変え終わった映像
    pub fn ready(&self, source: &Path) -> Option<PathBuf> {
        let at = self.dir.join(key(source)? + ".mp4");
        at.is_file().then_some(at)
    }

    fn settled(&self, key: &str) -> bool {
        ["mp4", "none"].iter().any(|e| self.dir.join(format!("{key}.{e}")).is_file())
    }

    pub fn ask(&self, sources: Vec<PathBuf>, chosen: bool) {
        if !self.tool.is_file() {
            return;
        }
        let keyed = sources.into_iter().filter_map(|source| Some(Item { key: key(&source)?, source, chosen }));
        let new: Vec<Item> = keyed.filter(|i| !self.settled(&i.key)).collect();
        let mut work = hold(&self.work);
        // 曲の多いフォルダでは数千になるので、1つずつ探さない
        let mut known: HashSet<String> = work.queue.iter().map(|i| i.key.clone()).chain(work.now.clone()).collect();
        for item in new {
            if chosen && work.now.as_ref() != Some(&item.key) {
                work.queue.retain(|i| i.key != item.key);
                work.queue.push_front(item);
            } else if known.insert(item.key.clone()) {
                work.queue.push_back(item);
            }
        }
        self.changed.notify_all();
    }

    fn work_through(&self) {
        loop {
            let item = {
                let mut work = hold(&self.work);
                work.now = None;
                loop {
                    if !work.playing
                        && work.wanted
                        && let Some(item) = work.queue.pop_front()
                    {
                        work.now = Some(item.key.clone());
                        break item;
                    }
                    work = self.changed.wait(work).unwrap_or_else(PoisonError::into_inner);
                }
            };
            if self.settled(&item.key) || !self.make_room(item.chosen) {
                continue;
            }
            let one = hold(&self.one);
            let part = self.dir.join("kept.part");
            let ended = self.convert(&item.source, &part, || {
                let work = hold(&self.work);
                work.playing || !work.wanted || (!item.chosen && work.queue.front().is_some_and(|i| i.chosen))
            });
            match ended {
                Ok(Ended::Done) => {
                    let size = fs::metadata(&part).map_or(0, |m| m.len());
                    if fs::rename(&part, self.dir.join(format!("{}.mp4", item.key))).is_ok() {
                        hold(&self.work).kept += size;
                    }
                }
                // 次からは試さない
                Ok(Ended::Failed) => drop(fs::write(self.dir.join(format!("{}.none", item.key)), b"")),
                Ok(Ended::Stopped) => {
                    let mut work = hold(&self.work);
                    // 割り込んだものの、次に続ける
                    work.now = None;
                    let at = work.queue.iter().take_while(|i| i.chosen && !item.chosen).count();
                    work.queue.insert(at, item);
                }
                Err(_) => {}
            }
            let _ = fs::remove_file(&part);
            drop(one);
        }
    }

    /// 場所を空ける。裏で変える分のために、前の控えは消さない
    fn make_room(&self, chosen: bool) -> bool {
        if fs::create_dir_all(&self.dir).is_err() || free_bytes(&self.dir).is_some_and(|n| n < MIN_FREE) {
            return false;
        }
        if hold(&self.work).kept < MAX_KEPT {
            return true;
        }
        if !chosen {
            return false;
        }
        let used = |e: &fs::DirEntry| e.metadata().and_then(|m| Ok((m.modified()?, m.len()))).ok();
        let mut all: Vec<_> =
            fs::read_dir(&self.dir).into_iter().flatten().flatten().filter_map(|e| used(&e).map(|(at, size)| (at, size, e.path()))).collect();
        all.sort();
        let mut kept: u64 = all.iter().map(|a| a.1).sum();
        for (_, size, path) in all {
            if kept < MAX_KEPT - GB {
                break;
            }
            if fs::remove_file(path).is_ok() {
                kept -= size;
            }
        }
        hold(&self.work).kept = kept;
        kept < MAX_KEPT
    }

    /// 音は BMS が鳴らすので、絵だけを残す。中身は信用できないので、開ける形式と場所を絞る
    fn convert(&self, from: &Path, to: &Path, stop: impl Fn() -> bool) -> std::io::Result<Ended> {
        let input = |path: &Path| {
            let mut at = std::ffi::OsString::from("file:");
            at.push(path);
            at
        };
        let mut command = Command::new(&self.tool);
        command
            .args([
                "-v",
                "quiet",
                "-nostdin",
                "-y",
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                "mpeg,mpegvideo,mpegts,avi,asf,mov",
                "-threads",
                "2",
                "-i",
            ])
            .arg(input(from))
            .args(["-map", "0:v:0", "-an", "-sn", "-dn", "-map_metadata", "-1", "-t", "900", "-fpsmax", "60"])
            .args(["-vf", "scale=2*trunc(iw*min(1\\,720/ih)/2):2*trunc(min(ih\\,720)/2),setsar=1,format=nv12"])
            .args(["-c:v", "h264_mf", "-rate_control", "quality", "-quality", "50", "-g", "30", "-threads", "2"])
            .args(["-fs", "500M", "-movflags", "+faststart", "-f", "mp4"])
            .arg(input(to));
        run(&mut command, TIME_LIMIT, MEMORY, stop)
    }

    /// リンクから取得した曲の映像。遊んでいる間は、終わるまで待つ
    fn convert_bytes(&self, bytes: &[u8]) -> Done<Vec<u8>> {
        let _one = hold(&self.one);
        fs::create_dir_all(&self.dir).map_err(text)?;
        let [from, to] = ["link.in", "link.part"].map(|n| self.dir.join(n));
        fs::write(&from, bytes).map_err(text)?;
        let ended = loop {
            drop(self.changed.wait_while(hold(&self.work), |w| w.playing).unwrap_or_else(PoisonError::into_inner));
            match self.convert(&from, &to, || hold(&self.work).playing) {
                Ok(Ended::Stopped) => {}
                ended => break ended,
            }
        };
        let made =
            if matches!(ended, Ok(Ended::Done)) { fs::read(&to).map_err(text) } else { Err("この映像は変換できませんでした".into()) };
        let _ = fs::remove_file(from);
        let _ = fs::remove_file(to);
        made
    }
}

/// 使った控えを、新しい順に残すための印
pub fn mark_used(kept: &Path) {
    let _ = File::options().write(true).open(kept).and_then(|f| f.set_modified(SystemTime::now()));
}

#[tauri::command]
pub fn movies_set(movies: State<Arc<Movies>>, playing: bool, wanted: bool) {
    let mut work = hold(&movies.work);
    (work.playing, work.wanted) = (playing, wanted);
    movies.changed.notify_all();
}

#[tauri::command]
pub fn movies_state(movies: State<Arc<Movies>>) -> Left {
    let work = hold(&movies.work);
    Left { left: work.queue.len() + usize::from(work.now.is_some()), bytes: work.kept }
}

#[tauri::command(async)]
pub fn movie_convert(movies: State<Arc<Movies>>, request: Request) -> Done<Response> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("映像が届いていません".into()) };
    movies.convert_bytes(bytes).map(Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_movies_without_a_playable_twin_are_old() {
        let names = ["BGA.MPG", "a.wmv", "A.mp4", "b.avi", "c.mpeg", "d.webm", "mpg"].map(String::from);
        assert_eq!(old_movies(&names).collect::<Vec<_>>(), ["BGA.MPG", "b.avi", "c.mpeg"]);
    }

    #[test]
    fn kept_movies_follow_the_source_and_chosen_ones_go_first() {
        let data = std::env::temp_dir().join(format!("shadow-movies-{}", std::process::id()));
        let tool = data.join("tool.exe");
        fs::create_dir_all(data.join("movies")).unwrap();
        fs::write(data.join("movies").join("kept.part"), b"half").unwrap();
        fs::write(&tool, b"").unwrap();
        let sources = ["a.mpg", "b.mpg", "c.mpg"].map(|n| data.join(n));
        for s in &sources {
            fs::write(s, b"one").unwrap();
        }
        let movies = Movies::open(&data, tool);
        assert!(!data.join("movies").join("kept.part").exists());
        movies.ask(sources.to_vec(), false);
        // 画面は、フォルダ名を小文字にして頼む
        movies.ask(vec![PathBuf::from(sources[1].to_str().unwrap().to_lowercase().replace('\\', "/"))], true);
        movies.ask(vec![sources[1].clone(), sources[2].clone()], false);
        assert_eq!(hold(&movies.work).queue.iter().map(|i| i.key.clone()).collect::<Vec<_>>(), [1, 0, 2].map(|i| key(&sources[i]).unwrap()));

        let kept = data.join("movies").join(key(&sources[0]).unwrap() + ".mp4");
        fs::write(&kept, b"movie").unwrap();
        assert_eq!(movies.ready(&sources[0]), Some(kept.clone()));
        // 画面から頼むときは、場所の区切りが / になる
        assert_eq!(movies.ready(Path::new(&sources[0].to_str().unwrap().replace('\\', "/"))), Some(kept));
        fs::write(&sources[0], b"another").unwrap();
        assert_eq!(movies.ready(&sources[0]), None);
        // 変えられなかったものは、二度と並ばない
        fs::write(data.join("movies").join(key(&sources[0]).unwrap() + ".none"), b"").unwrap();
        hold(&movies.work).queue.clear();
        movies.ask(vec![sources[0].clone(), data.join("ない.mpg")], true);
        assert!(hold(&movies.work).queue.is_empty());
        assert_eq!(Movies::open(&data, data.join("ない.exe")).work.lock().unwrap().kept, 5);
        fs::remove_dir_all(data).unwrap();
    }
}
