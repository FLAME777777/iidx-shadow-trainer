//! 画面で再生できない旧い映像（mpg・wmv・avi）を、同梱の ffmpeg で mp4 に変えて、控えておく（MED-005）。
//! 元のファイルには触らない。曲が流れている間は、変換しない
use std::collections::{HashSet, VecDeque};
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use shadow_core::helper::{Ended, free_bytes, run};
use tauri::State;
use tauri::ipc::{InvokeBody, Request, Response};

use crate::{Done, text};

/// 変え方を変えたら上げる。前の控えは使われなくなり、古いものから消える
const METHOD: u32 = 1;
const OLD: [&str; 4] = ["mpg", "mpeg", "wmv", "avi"];
const PLAYABLE: [&str; 4] = ["mp4", "webm", "m4v", "ogv"];
const GB: u64 = 1024 * 1024 * 1024;
/// 控えの合計の上限と、機器に残しておく空き
#[derive(Clone, Copy)]
pub struct Room {
    kept: u64,
    free: u64,
}
impl Room {
    /// 検証では、小さな値に替える（`控え,空き` を MB で）
    pub fn from_env() -> Self {
        let given = std::env::var("SHADOW_TRAINER_MOVIES_MB").ok();
        let mb = given.as_deref().and_then(|v| v.split_once(',')).and_then(|(k, f)| Some((k.parse::<u64>().ok()?, f.parse::<u64>().ok()?)));
        mb.map_or(Self { kept: 20 * GB, free: 5 * GB }, |(k, f)| Self { kept: k << 20, free: f << 20 })
    }

    /// 裏で変えるのは、ここまで。残りは、選んだ曲のために空けておく。ここまで使うと、消しては変え直すことになる
    fn behind(self) -> u64 {
        self.kept - self.kept / 20
    }
}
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
    /// 選曲で選んだ順。大きいほど新しく、先に変える。0 は、裏で順に変えるもの
    order: u64,
}

/// 遊んでいるか
#[derive(Clone, Copy, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Free,
    /// 準備中と、始まる前の空白。これから流す曲の映像だけを変える
    Starting,
    /// 曲が流れている。何も変えない
    Playing,
}

#[derive(Default)]
struct Work {
    /// order の大きい順
    queue: VecDeque<Item>,
    /// 変換しているものと、その order
    now: Option<(String, u64)>,
    /// 最後に選んだ曲の order
    latest: u64,
    phase: Phase,
    /// 変え終わった数。変えられなかったものも数える
    done: u64,
    /// 映像を出さない設定では、変えない
    wanted: bool,
    kept: u64,
}

impl Work {
    fn may(&self, order: u64) -> bool {
        self.wanted
            && match self.phase {
                Phase::Free => true,
                Phase::Starting => order > 0 && order == self.latest,
                Phase::Playing => false,
            }
    }

    /// 変換しているものを、続けてよいか
    fn goes_on(&self) -> bool {
        self.now.as_ref().is_some_and(|(_, order)| self.may(*order) && self.queue.front().is_none_or(|i| i.order <= *order))
    }

    /// 同じ order の中では、後ろに並べる
    fn put(&mut self, item: Item) {
        let at = self.queue.partition_point(|i| i.order >= item.order);
        self.queue.insert(at, item);
    }
}

#[derive(Serialize)]
pub struct Left {
    left: usize,
    bytes: u64,
    done: u64,
}

pub struct Movies {
    dir: PathBuf,
    tool: PathBuf,
    room: Room,
    work: Mutex<Work>,
    changed: Condvar,
    /// 変換は、いつも1つずつ
    one: Mutex<()>,
    /// リンクから取得した曲の順番待ち
    link: Mutex<()>,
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
    pub fn open(data: &Path, tool: PathBuf, room: Room) -> Arc<Self> {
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
        let work = Mutex::new(Work { kept, ..Work::default() });
        Arc::new(Self { dir, tool, room, work, changed: Condvar::new(), one: Mutex::default(), link: Mutex::default() })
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

    /// 待っても変わらない。変えられなかったか、変える部品か場所がない
    pub fn hopeless(&self, source: &Path) -> bool {
        !self.tool.is_file() || self.full() || key(source).is_none_or(|k| self.dir.join(k + ".none").is_file())
    }

    fn full(&self) -> bool {
        free_bytes(self.dir.parent().unwrap_or(&self.dir)).is_some_and(|n| n < self.room.free)
    }

    pub fn ask(&self, sources: Vec<PathBuf>, chosen: bool) {
        if !self.tool.is_file() {
            return;
        }
        let keyed = sources.into_iter().filter_map(|source| Some((key(&source)?, source)));
        let new: Vec<_> = keyed.filter(|(key, _)| !self.settled(key)).collect();
        if new.is_empty() {
            return;
        }
        let mut work = hold(&self.work);
        if chosen {
            work.latest += 1;
            let order = work.latest;
            for (key, source) in new {
                if let Some(now) = work.now.as_mut().filter(|n| n.0 == key) {
                    now.1 = order;
                    continue;
                }
                work.queue.retain(|i| i.key != key);
                work.put(Item { source, key, order });
            }
        } else {
            // 曲の多いフォルダでは数千になるので、1つずつ探さない
            let mut known: HashSet<String> = work.queue.iter().map(|i| i.key.clone()).chain(work.now.as_ref().map(|n| n.0.clone())).collect();
            work.queue.extend(new.into_iter().filter(|(key, _)| known.insert(key.clone())).map(|(key, source)| Item { source, key, order: 0 }));
        }
        self.changed.notify_all();
    }

    fn work_through(&self) {
        loop {
            let (source, key) = {
                let mut work = hold(&self.work);
                work.now = None;
                loop {
                    if work.queue.front().is_some_and(|i| work.may(i.order))
                        && let Some(item) = work.queue.pop_front()
                    {
                        work.now = Some((item.key.clone(), item.order));
                        break (item.source, item.key);
                    }
                    work = self.changed.wait(work).unwrap_or_else(PoisonError::into_inner);
                }
            };
            let chosen = || hold(&self.work).now.as_ref().is_some_and(|n| n.1 > 0);
            if self.settled(&key) || !self.make_room(chosen()) {
                continue;
            }
            let one = hold(&self.one);
            let part = self.dir.join("kept.part");
            let ended = self.convert(&source, &part, || !hold(&self.work).goes_on());
            match ended {
                Ok(Ended::Done) => {
                    let size = fs::metadata(&part).map_or(0, |m| m.len());
                    if fs::rename(&part, self.dir.join(format!("{key}.mp4"))).is_ok() {
                        hold(&self.work).kept += size;
                    }
                }
                // 次からは試さない
                Ok(Ended::Failed) => drop(fs::write(self.dir.join(format!("{key}.none")), b"")),
                Ok(Ended::Stopped) => {
                    let mut work = hold(&self.work);
                    if let Some((key, order)) = work.now.take() {
                        // 割り込まれても、同じ曲の中では先頭に戻す
                        let at = work.queue.partition_point(|i| i.order > order);
                        work.queue.insert(at, Item { source, key, order });
                    }
                }
                Err(_) => {}
            }
            hold(&self.work).done += 1;
            let _ = fs::remove_file(&part);
            drop(one);
        }
    }

    /// 場所を空ける。裏で変える分のために、前の控えは消さない
    fn make_room(&self, chosen: bool) -> bool {
        if fs::create_dir_all(&self.dir).is_err() || self.full() {
            return false;
        }
        let kept = hold(&self.work).kept;
        if !chosen {
            return kept < self.room.behind();
        }
        if kept < self.room.kept {
            return true;
        }
        let used = |e: &fs::DirEntry| e.metadata().and_then(|m| Ok((m.modified()?, m.len()))).ok();
        let mut all: Vec<_> =
            fs::read_dir(&self.dir).into_iter().flatten().flatten().filter_map(|e| used(&e).map(|(at, size)| (at, size, e.path()))).collect();
        // 変えられなかった印は、場所を取らないので残す
        all.retain(|a| a.1 > 0);
        all.sort();
        let mut kept: u64 = all.iter().map(|a| a.1).sum();
        for (_, size, path) in all {
            if kept < self.room.behind() {
                break;
            }
            if fs::remove_file(path).is_ok() {
                kept -= size;
            }
        }
        hold(&self.work).kept = kept;
        kept < self.room.kept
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
        let _link = hold(&self.link);
        fs::create_dir_all(&self.dir).map_err(text)?;
        let [from, to] = ["link.in", "link.part"].map(|n| self.dir.join(n));
        fs::write(&from, bytes).map_err(text)?;
        let ended = loop {
            drop(self.changed.wait_while(hold(&self.work), |w| w.phase != Phase::Free).unwrap_or_else(PoisonError::into_inner));
            // 待つ間は、これから流す曲の変換に譲る
            let _one = hold(&self.one);
            match self.convert(&from, &to, || hold(&self.work).phase != Phase::Free) {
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
pub fn movies_set(movies: State<Arc<Movies>>, phase: Phase, wanted: bool) {
    let mut work = hold(&movies.work);
    (work.phase, work.wanted) = (phase, wanted);
    movies.changed.notify_all();
}

#[tauri::command]
pub fn movies_state(movies: State<Arc<Movies>>) -> Left {
    let work = hold(&movies.work);
    Left { left: work.queue.len() + usize::from(work.now.is_some()), bytes: work.kept, done: work.done }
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
        let movies = Movies::open(&data, tool, Room::from_env());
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
        assert_eq!(Movies::open(&data, data.join("ない.exe"), Room::from_env()).work.lock().unwrap().kept, 5);
        fs::remove_dir_all(data).unwrap();
    }

    #[test]
    fn only_the_song_about_to_start_is_converted_before_it_and_nothing_during_it() {
        let item = |key: &str, order| Item { source: PathBuf::new(), key: key.into(), order };
        let mut work = Work { wanted: true, latest: 2, ..Work::default() };
        for (key, order) in [("behind", 0), ("older", 1), ("newest", 2), ("newest's second", 2)] {
            work.put(item(key, order));
        }
        assert_eq!(work.queue.iter().map(|i| i.key.as_str()).collect::<Vec<_>>(), ["newest", "newest's second", "older", "behind"]);
        let may = |work: &Work| [0, 1, 2].map(|order| work.may(order));
        assert_eq!(may(&work), [true, true, true]);
        work.phase = Phase::Starting;
        assert_eq!(may(&work), [false, false, true]);
        work.phase = Phase::Playing;
        assert_eq!(may(&work), [false, false, false]);
        // 後から選んだ曲には譲り、先に選んだ曲には譲らない
        work.phase = Phase::Free;
        for (order, goes_on) in [(0, false), (1, false), (2, true)] {
            work.now = Some(("now".into(), order));
            assert_eq!(work.goes_on(), goes_on, "{order}");
        }
    }

    #[test]
    fn the_oldest_kept_movies_make_room_only_for_chosen_songs() {
        let data = std::env::temp_dir().join(format!("shadow-movies-room-{}", std::process::id()));
        let dir = data.join("movies");
        fs::create_dir_all(&dir).unwrap();
        // 100バイトまで。裏の分は95バイトまで
        let put = |n: u64, size: usize| {
            let at = dir.join(format!("{n}.mp4"));
            fs::write(&at, vec![0; size]).unwrap();
            File::options().write(true).open(at).unwrap().set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000 + n)).unwrap();
        };
        let left = || {
            let mut names: Vec<_> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
            names.sort();
            names
        };
        let open = |kept, free| Movies::open(&data, data.join("ない.exe"), Room { kept, free });
        for n in 1..=4 {
            put(n, 24);
        }
        fs::write(dir.join("0.none"), b"").unwrap();
        assert!(!open(100, 0).make_room(false), "裏の分は、上限の手前で止まる");
        assert!(open(100, 0).make_room(true));
        assert_eq!(left().len(), 5, "まだ入るので、消さない");
        put(5, 24);
        // いちばん古い控えを使うと、消す順番が最後になる
        mark_used(&dir.join("1.mp4"));
        let movies = open(100, 0);
        assert!(!movies.make_room(false));
        assert_eq!(left().len(), 6, "裏の分のためには、消さない");
        assert!(movies.make_room(true));
        assert_eq!(left(), ["0.none", "1.mp4", "4.mp4", "5.mp4"]);
        assert_eq!(hold(&movies.work).kept, 72);
        assert!(!open(100, u64::MAX).make_room(true), "機器の空きがなければ、選んだ曲でも変えない");
        assert_eq!(left().len(), 4);
        fs::remove_dir_all(data).unwrap();
    }
}
