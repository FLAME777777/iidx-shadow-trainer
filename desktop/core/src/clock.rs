use std::sync::OnceLock;
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};

/// 入力・音・画面で共通に使う時刻（秒）。Windows の高精度カウンター
pub fn now_sec() -> f64 {
    let mut count = 0;
    // 失敗するのは Windows XP より前だけ
    let _ = unsafe { QueryPerformanceCounter(&mut count) };
    ticks_to_sec(count)
}

pub fn ticks_to_sec(ticks: i64) -> f64 {
    static FREQUENCY: OnceLock<f64> = OnceLock::new();
    let frequency = FREQUENCY.get_or_init(|| {
        let mut f = 0;
        let _ = unsafe { QueryPerformanceFrequency(&mut f) };
        f.max(1) as f64
    });
    ticks as f64 / frequency
}
