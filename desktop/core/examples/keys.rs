//! INPUT-001 の自動検証。合成した打鍵を送り、取りこぼしと、時刻の差を出す。
//! `cargo run --release --example keys -- [回数]`
use shadow_core::clock::now_sec;
use shadow_core::input::{Change, Input};
use std::sync::mpsc::channel;
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::*;

/// F24。どのアプリも使わない鍵の位置
const SCAN: u16 = 0x76;

fn main() {
    use windows::Win32::System::Threading::*;
    let _ = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL) };
    let count: usize = std::env::args().nth(1).and_then(|v| v.parse().ok()).unwrap_or(1000);
    let (tx, rx) = channel();
    let _input = Input::start(move |e| {
        if let Change::Key { scan: SCAN, down } = e.change {
            let _ = tx.send((down, e.at_sec));
        }
    })
    .expect("入力を開けない");
    let mut late = Vec::new();
    let mut ours = Vec::new();
    let mut missed = 0;
    for i in 0..count * 2 {
        let down = i % 2 == 0;
        let flags = if down { KEYEVENTF_SCANCODE } else { KEYEVENTF_SCANCODE | KEYEVENTF_KEYUP };
        let key = INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wScan: SCAN, dwFlags: flags, ..Default::default() } } };
        let sent = now_sec();
        unsafe { SendInput(&[key], size_of::<INPUT>() as i32) };
        let returned = now_sec();
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok((got, at)) if got == down => {
                late.push((at - sent) * 1000.0);
                ours.push((at - returned).max(0.0) * 1000.0);
            }
            _ => missed += 1,
        }
        // 16分のトリルより速い間隔を混ぜる
        std::thread::sleep(Duration::from_micros(500 + (i as u64 * 379) % 4000));
    }
    let line = |name: &str, v: &mut Vec<f64>| {
        v.sort_by(f64::total_cmp);
        let at = |p: f64| v[((v.len() - 1) as f64 * p) as usize];
        println!("{name}: 中央 {:.3} 99% {:.3} 最大 {:.3} ms", at(0.5), at(0.99), at(1.0));
        at(1.0)
    };
    line("送り始めから（ほかのアプリの割り込みを含む）", &mut late);
    let worst = line("Windows が受け付けてから", &mut ours);
    let ok = missed == 0 && worst <= 1.0;
    println!("{count}回（押す・離す）取りこぼし {missed} → {}", if ok { "合格" } else { "不合格" });
    std::process::exit(if ok { 0 } else { 1 });
}
