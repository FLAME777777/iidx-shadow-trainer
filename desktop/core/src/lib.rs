//! 入力と音。画面（WebView）を通さずに、叩いてから鳴るまでを終わらせる。

pub mod clock;
pub mod files;
pub mod helper;
pub mod input;
pub mod mixer;
pub mod single;
pub mod sound;

/// 音の機器を使うスレッドの、最初に1回だけ呼ぶ
pub fn init_com() {
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}
