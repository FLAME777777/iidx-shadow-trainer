//! rar は `rars`（Apache-2.0）で開く。Windows の部品は、ソリッドや音の専用圧縮を使った RAR を開けない。
//! 7z・lzh は、Windows に付属の部品（archiveint.dll。中身は libarchive）を直接呼ぶ。
//! 同じ部品を使う `tar.exe` は、名前を Windows の言語の文字に直すので、「é」や「♥」のある書庫を開けない
use std::ffi::{CStr, c_char, c_int, c_void};
use std::cell::RefCell;
use std::io::Write;
use std::rc::Rc;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use crate::Done;

const MAX_UNPACKED: usize = 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;
const LIMIT: Duration = Duration::from_secs(120);
/// 取り出すファイル。プログラムなどは渡さない。mpg・mpeg・wmv・avi は、しまう前に変換する（movies.rs）。並びは `soundFiles.ts` と同じ
const WANTED: [&str; 23] = [
    "bms", "bme", "bml", "wav", "ogg", "mp3", "flac", "opus", "m4a", "bmp", "png", "jpg", "jpeg", "gif", "webp", "mp4", "webm", "m4v", "ogv", "mpg",
    "mpeg", "wmv", "avi",
];

const EOF: c_int = 1;
const WARN: c_int = -20;
const REGULAR: u16 = 0o100_000;
const SYSTEM32_ONLY: u32 = 0x800;

type Handle = *mut c_void;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(name: *const u16, file: Handle, flags: u32) -> Handle;
    fn GetProcAddress(module: Handle, name: *const c_char) -> *const c_void;
    fn MultiByteToWideChar(page: u32, flags: u32, from: *const u8, length: c_int, to: *mut u16, room: c_int) -> c_int;
}

macro_rules! library {
    ($($name:ident: fn($($arg:ty),*) -> $out:ty;)*) => {
        struct Library { $($name: unsafe extern "C" fn($($arg),*) -> $out,)* }
        impl Library {
            fn load() -> Option<Self> {
                let name: Vec<u16> = "archiveint.dll\0".encode_utf16().collect();
                // SAFETY: 名前は 0 で終わる。探すのは System32 の中だけ
                let module = unsafe { LoadLibraryExW(name.as_ptr(), std::ptr::null_mut(), SYSTEM32_ONLY) };
                if module.is_null() {
                    return None;
                }
                Some(Self { $($name: {
                    // SAFETY: 名前は 0 で終わる。読み込んだ部品は、終わるまで手放さない
                    let at = unsafe { GetProcAddress(module, concat!(stringify!($name), "\0").as_ptr().cast()) };
                    if at.is_null() {
                        return None;
                    }
                    // SAFETY: libarchive 3 の archive.h・archive_entry.h にある形と同じ
                    unsafe { std::mem::transmute::<*const c_void, unsafe extern "C" fn($($arg),*) -> $out>(at) }
                },)* })
            }
        }
    };
}

library! {
    archive_read_new: fn() -> Handle;
    archive_read_free: fn(Handle) -> c_int;
    archive_read_support_format_rar: fn(Handle) -> c_int;
    archive_read_support_format_rar5: fn(Handle) -> c_int;
    archive_read_support_format_7zip: fn(Handle) -> c_int;
    archive_read_support_format_lha: fn(Handle) -> c_int;
    archive_read_set_options: fn(Handle, *const c_char) -> c_int;
    archive_read_open_memory: fn(Handle, *const c_void, usize) -> c_int;
    archive_read_next_header: fn(Handle, *mut Handle) -> c_int;
    archive_read_data: fn(Handle, *mut c_void, usize) -> isize;
    archive_error_string: fn(Handle) -> *const c_char;
    archive_entry_pathname_w: fn(Handle) -> *const u16;
    archive_entry_filetype: fn(Handle) -> u16;
}

fn library() -> Done<&'static Library> {
    static LIBRARY: OnceLock<Option<Library>> = OnceLock::new();
    LIBRARY.get_or_init(Library::load).as_ref().ok_or_else(|| "この Windows には、rar・7z・lzh を開く部品がありません。展開してから、フォルダを足してください".into())
}

/// 開いている間だけ生きる。途中で戻っても片付く
struct Reader<'a> {
    lib: &'a Library,
    at: Handle,
}

impl Drop for Reader<'_> {
    fn drop(&mut self) {
        // SAFETY: new で受け取ったものを、1回だけ返す
        unsafe { (self.lib.archive_read_free)(self.at) };
    }
}

impl Reader<'_> {
    fn problem(&self) -> String {
        // SAFETY: 返るのは、次の呼び出しまで生きている文字列か、空
        let said = unsafe {
            let p = (self.lib.archive_error_string)(self.at);
            if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
        };
        if said.to_lowercase().contains("passphrase") || said.to_lowercase().contains("encrypt") {
            return "パスワード付きの書庫は開けません".into();
        }
        format!("書庫を開けませんでした（壊れているか、対応していない形式です。{said}）")
    }
}

pub fn wanted(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, e)| WANTED.iter().any(|w| e.eq_ignore_ascii_case(w)))
}

/// 古い RAR の名前。UTF-8 でなければ Shift_JIS とみなす
fn legacy_name(raw: &[u8]) -> String {
    if let Ok(name) = std::str::from_utf8(raw) {
        return name.into();
    }
    let length = c_int::try_from(raw.len()).unwrap_or(0);
    let mut wide = vec![0u16; raw.len()];
    // SAFETY: どちらの領域も、渡した長さだけある。文字の数は、元のバイト数を超えない
    let n = unsafe { MultiByteToWideChar(932, 0, raw.as_ptr(), length, wide.as_mut_ptr(), length) };
    String::from_utf16_lossy(&wide[..usize::try_from(n).unwrap_or(0)])
}

/// 取り出した中身を受け取る。大きすぎるか、時間がかかりすぎたら止める
struct Sink {
    body: Option<Rc<RefCell<Vec<u8>>>>,
    total: Rc<RefCell<usize>>,
    started: Instant,
}

impl Write for Sink {
    fn write(&mut self, part: &[u8]) -> std::io::Result<usize> {
        if self.started.elapsed() > LIMIT {
            return Err(std::io::Error::other("書庫を開くのに時間がかかりすぎています"));
        }
        if let Some(body) = &self.body {
            *self.total.borrow_mut() += part.len();
            if *self.total.borrow() > MAX_UNPACKED {
                return Err(std::io::Error::other("中身が大きすぎます（1GB まで）"));
            }
            body.borrow_mut().extend_from_slice(part);
        }
        Ok(part.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn unpack_rar(bytes: &[u8]) -> Done<Vec<(String, Vec<u8>)>> {
    let problem = |e: rars::Error| match e {
        rars::Error::NeedPassword => "パスワード付きの書庫は開けません".to_string(),
        e => format!("書庫を開けませんでした（{e}）"),
    };
    let total = Rc::new(RefCell::new(0));
    let started = Instant::now();
    let mut found: Vec<(String, Rc<RefCell<Vec<u8>>>)> = Vec::new();
    let mut count = 0;
    let options = rars::ArchiveReadOptions::new().with_max_header_count(MAX_ENTRIES as u64).with_strict_member_sizes(true);
    let archive = rars::ArchiveReader::read_owned_with_options(bytes.to_vec(), options).map_err(problem)?;
    archive
        .extract_to_with_options(options, |entry| {
            count += 1;
            let name = legacy_name(&entry.name);
            let body = (!entry.is_directory && wanted(&name)).then(|| Rc::new(RefCell::new(Vec::new())));
            if let Some(body) = &body {
                found.push((name, body.clone()));
            }
            Ok(Box::new(Sink { body, total: total.clone(), started }))
        })
        .map_err(problem)?;
    Ok(found.into_iter().map(|(name, body)| (name, body.take())).collect())
}

/// 譜面と音だけを、場所と中身の組で返す。1つでも読めなければ失敗にする。音の欠けた曲を、そろった曲に見せないため
pub fn unpack(bytes: &[u8]) -> Done<Vec<(String, Vec<u8>)>> {
    if !bytes.starts_with(b"Rar!") {
        return unpack_others(bytes);
    }
    // Windows の部品は、ソリッドや、音の圧縮に専用の仕組みを使った RAR を開けない。反対に開けるときのために、後で試す
    unpack_rar(bytes).or_else(|e| unpack_others(bytes).map_err(|_| e))
}

fn unpack_others(bytes: &[u8]) -> Done<Vec<(String, Vec<u8>)>> {
    let lib = library()?;
    // SAFETY: どの呼び出しも、生きている reader と、大きさの分かっている領域だけを渡す。bytes は reader より長く生きる
    unsafe {
        let at = (lib.archive_read_new)();
        if at.is_null() {
            return Err("書庫を開く準備ができませんでした".into());
        }
        let reader = Reader { lib, at };
        (lib.archive_read_support_format_rar)(at);
        (lib.archive_read_support_format_rar5)(at);
        (lib.archive_read_support_format_7zip)(at);
        (lib.archive_read_support_format_lha)(at);
        // 古い書庫の名前は Shift_JIS。Windows の言語によらず読む
        for option in [c"rar:hdrcharset=CP932", c"lha:hdrcharset=CP932"] {
            (lib.archive_read_set_options)(at, option.as_ptr());
        }
        if (lib.archive_read_open_memory)(at, bytes.as_ptr().cast(), bytes.len()) < WARN {
            return Err(reader.problem());
        }
        let started = Instant::now();
        let mut found = Vec::new();
        let mut total = 0;
        let mut part = vec![0u8; 256 * 1024];
        for count in 0.. {
            if count > MAX_ENTRIES {
                return Err("書庫の中のファイルが多すぎます".into());
            }
            let mut entry = std::ptr::null_mut();
            let state = (lib.archive_read_next_header)(at, &mut entry);
            if state == EOF {
                break;
            }
            if state < WARN {
                return Err(reader.problem());
            }
            if (lib.archive_entry_filetype)(entry) != REGULAR {
                continue;
            }
            let name = (lib.archive_entry_pathname_w)(entry);
            if name.is_null() {
                return Err("書庫の中の名前を読めませんでした".into());
            }
            let length = (0..).take_while(|&i| *name.add(i) != 0).count();
            let name = String::from_utf16_lossy(std::slice::from_raw_parts(name, length));
            if !wanted(&name) {
                continue;
            }
            let mut body = Vec::new();
            loop {
                let n = (lib.archive_read_data)(at, part.as_mut_ptr().cast(), part.len());
                if n == 0 {
                    break;
                }
                let Some(read) = usize::try_from(n).ok().and_then(|n| part.get(..n)) else { return Err(reader.problem()) };
                body.extend_from_slice(read);
                total += read.len();
                if total > MAX_UNPACKED {
                    return Err("中身が大きすぎます（1GB まで）".into());
                }
                if started.elapsed() > LIMIT {
                    return Err("書庫を開くのに時間がかかりすぎています".into());
                }
            }
            found.push((name, body));
        }
        Ok(found)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 書庫はどれも自作で、中身は数文字
    #[test]
    fn archives_are_read_whatever_the_language_of_windows() {
        let names = |bytes: &[u8]| unpack(bytes).unwrap().into_iter().map(|(n, b)| (n.replace('\\', "/"), b.len())).collect::<Vec<_>>();
        assert_eq!(names(include_bytes!("../tests/data/song.7z")), [("曲/a.BMS".to_string(), 9), ("曲/bg.png".to_string(), 3), ("曲/k.ogg".to_string(), 3)]);
        assert_eq!(names(include_bytes!("../tests/data/names.7z")), [("café ♥ 한/a.bms".to_string(), 9), ("café ♥ 한/k.ogg".to_string(), 3)]);
        assert_eq!(names(include_bytes!("../tests/data/sjis.lzh")), [("曲/ａ♪.bms".to_string(), 19)]);
    }

    /// ソリッドの RAR。Windows の部品では開けない形
    #[test]
    fn solid_rar_is_read_and_broken_ones_are_refused() {
        let whole = include_bytes!("../tests/data/solid.rar");
        let got = unpack(whole).unwrap();
        assert_eq!(got.iter().map(|(n, b)| (n.as_str(), b.len())).collect::<Vec<_>>(), [("曲/a.bms", 3600), ("曲/bg.png", 2700), ("曲/k.ogg", 1800)]);
        assert_eq!(got[2].1, b"#TITLE A\n".repeat(200));
        assert!(unpack(&whole[..whole.len() - 40]).is_err());
        let mut bad = whole.to_vec();
        bad[90] ^= 0xff;
        assert!(unpack(&bad).is_err());
    }

    #[test]
    fn programs_are_left_out() {
        assert!(["a.bme", "K.OGG", "bg.png", "bga.mp4", "bga.MPG", "bga.wmv", "bga.avi"].iter().all(|n| wanted(n)));
        assert!(!["setup.exe", "run.bat", "lib.dll", "readme.txt", "png"].iter().any(|n| wanted(n)));
    }

    #[test]
    fn broken_archives_are_refused() {
        assert!(unpack(b"Rar!broken").is_err());
        let whole = include_bytes!("../tests/data/song.7z");
        assert!(unpack(&whole[..whole.len() - 40]).is_err());
        let mut bad = whole.to_vec();
        bad[40] ^= 0xff;
        assert!(unpack(&bad).is_err());
    }
}
