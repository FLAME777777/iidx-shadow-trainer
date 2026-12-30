//! 同じ置き場所を使うアプリを、2つ同時に動かさない
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;

use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError, HANDLE};
use windows::Win32::System::Threading::{CreateEventW, INFINITE, SetEvent, WaitForSingleObject};
use windows::Win32::UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow};
use windows::core::HSTRING;

/// 先に動いているほうが持つ合図
pub struct First(HANDLE);
unsafe impl Send for First {}

/// 先に動いているものがあれば、知らせてから None を返す
pub fn claim(place: &Path) -> Option<First> {
    let mut hasher = DefaultHasher::new();
    place.to_string_lossy().to_lowercase().hash(&mut hasher);
    let name = HSTRING::from(format!("Local\\ShadowTrainer-{:016x}", hasher.finish()));
    let event = unsafe { CreateEventW(None, false, false, &name) }.ok()?;
    if unsafe { GetLastError() } != ERROR_ALREADY_EXISTS {
        return Some(First(event));
    }
    // 前に出られるのは、今触られているほうだけ。その権利をゆずる
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };
    let _ = unsafe { SetEvent(event) };
    None
}

impl First {
    /// 後から起動されるたびに呼ぶ
    pub fn listen(self, mut called: impl FnMut() + Send + 'static) {
        std::thread::spawn(move || {
            let First(event) = { self };
            loop {
                unsafe { WaitForSingleObject(event, INFINITE) };
                called();
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[test]
    fn the_second_one_calls_the_first() {
        let place = std::env::temp_dir().join(format!("shadow-single-{}", std::process::id()));
        let first = claim(&place).unwrap();
        let (tx, rx) = channel();
        first.listen(move || tx.send(()).unwrap());
        assert!(claim(&place).is_none());
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert!(claim(&place.join("別")).is_some());
    }
}
