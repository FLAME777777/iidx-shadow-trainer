//! Raw Input が届くかを見る。届いた数と、送ってから届くまでの時間だけを出す（どの鍵かは出さない）
use shadow_core::clock::now_sec;
use shadow_core::input::{Control, Input};
use std::sync::mpsc::channel;
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::*;

fn main() {
    /// 何にも割り当てられていない鍵
    const F24: u16 = 0x87;
    let (tx, rx) = channel();
    let _input = Input::start(move |e| {
        if matches!(e.control, Control::Key(F24)) {
            let _ = tx.send((e.at_sec, now_sec()));
        }
    })
    .expect("入力を開けない");
    let mut ms = Vec::new();
    for i in 0..40 {
        let flags = if i % 2 == 0 { KEYBD_EVENT_FLAGS(0) } else { KEYEVENTF_KEYUP };
        let ki = KEYBDINPUT { wVk: VIRTUAL_KEY(F24), wScan: 0x76, dwFlags: flags, ..Default::default() };
        let at = now_sec();
        unsafe { SendInput(&[INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki } }], size_of::<INPUT>() as i32) };
        if let Ok((seen, _)) = rx.recv_timeout(Duration::from_millis(200)) {
            ms.push((seen - at) * 1000.0);
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    ms.sort_by(f64::total_cmp);
    println!("{}/40 届いた 中央 {:?} 最大 {:?} ms", ms.len(), ms.get(ms.len() / 2), ms.last());
}
