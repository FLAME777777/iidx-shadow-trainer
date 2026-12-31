//! rar・7z・lzh を開く。Windows に付属の部品（archiveint.dll。中身は libarchive）を直接呼ぶ。
//! 同じ部品を使う `tar.exe` は、名前を Windows の言語の文字に直すので、「é」や「♥」のある書庫を開けない
use std::ffi::{CStr, c_char, c_int, c_void};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use crate::Done;

const MAX_UNPACKED: usize = 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;
const LIMIT: Duration = Duration::from_secs(120);
/// 取り出すファイル。画像・動画・プログラムは画面へ渡さない
const WANTED: [&str; 9] = ["bms", "bme", "bml", "wav", "ogg", "mp3", "flac", "opus", "m4a"];

const EOF: c_int = 1;
const WARN: c_int = -20;
const REGULAR: u16 = 0o100_000;
const SYSTEM32_ONLY: u32 = 0x800;

type Handle = *mut c_void;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LoadLibraryExW(name: *const u16, file: Handle, flags: u32) -> Handle;
    fn GetProcAddress(module: Handle, name: *const c_char) -> *const c_void;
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

fn wanted(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, e)| WANTED.iter().any(|w| e.eq_ignore_ascii_case(w)))
}

/// 譜面と音だけを、場所と中身の組で返す。1つでも読めなければ失敗にする。音の欠けた曲を、そろった曲に見せないため
pub fn unpack(bytes: &[u8]) -> Done<Vec<(String, Vec<u8>)>> {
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
        // 画像（曲/bg.png）は取り出さない
        assert_eq!(names(include_bytes!("../tests/data/song.7z")), [("曲/a.BMS".to_string(), 9), ("曲/k.ogg".to_string(), 3)]);
        assert_eq!(names(include_bytes!("../tests/data/names.7z")), [("café ♥ 한/a.bms".to_string(), 9), ("café ♥ 한/k.ogg".to_string(), 3)]);
        assert_eq!(names(include_bytes!("../tests/data/sjis.lzh")), [("曲/ａ♪.bms".to_string(), 19)]);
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
