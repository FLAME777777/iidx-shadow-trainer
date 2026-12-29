//! 合成した打鍵を送り、音が混ざるまでと、画面が変わるまでの時間を測る。
//!
//! measure --title <窓の名前の一部> --key <キー> --area x,y,w,h [--n 40] [--out 結果.csv]
//!
//! 音は Windows の出力の録音、画面は画面の取り込みで拾うので、どのアプリも同じ条件で比べられる。
//! 機器を占有する音（排他）は録音できない。スピーカーやモニターの中の遅れも入らない。

mod screen;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use shadow_core::clock::now_sec;
use wasapi::{DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat, initialize_mta};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetLastInputInfo, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, LASTINPUTINFO,
    MAPVK_VK_TO_VSC, MapVirtualKeyW, SendInput, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClientRect, GetForegroundWindow, GetWindowTextW, IsWindowVisible, SetForegroundWindow,
};
use windows::core::BOOL;

type Result<T> = std::result::Result<T, String>;

struct Args {
    title: String,
    key: u16,
    area: [i32; 4],
    count: usize,
    out: Option<String>,
    /// 持ち主が操作していない時間（秒）。これより短ければ始めない
    idle_sec: u32,
}

fn args() -> Result<Args> {
    let list: Vec<String> = std::env::args().skip(1).collect();
    let get = |name: &str| list.iter().position(|a| a == name).and_then(|i| list.get(i + 1)).cloned();
    let area: Vec<i32> = get("--area").ok_or("--area")?.split(',').filter_map(|v| v.parse().ok()).collect();
    let key = get("--key").and_then(|k| k.chars().next()).ok_or("--key")?.to_ascii_uppercase();
    Ok(Args {
        title: get("--title").ok_or("--title")?,
        key: key as u16,
        area: area.try_into().map_err(|_| "--area は x,y,w,h")?,
        count: get("--n").and_then(|v| v.parse().ok()).unwrap_or(40),
        out: get("--out"),
        idle_sec: get("--idle").and_then(|v| v.parse().ok()).unwrap_or(60),
    })
}

fn find_window(part: &str) -> Option<HWND> {
    struct Search<'a> {
        part: &'a str,
        found: Option<HWND>,
    }
    unsafe extern "system" fn visit(hwnd: HWND, state: LPARAM) -> BOOL {
        let search = unsafe { &mut *(state.0 as *mut Search) };
        let mut text = [0u16; 256];
        let n = unsafe { GetWindowTextW(hwnd, &mut text) } as usize;
        if unsafe { IsWindowVisible(hwnd) }.as_bool() && String::from_utf16_lossy(&text[..n]).contains(search.part) {
            search.found = Some(hwnd);
            return false.into();
        }
        true.into()
    }
    let mut search = Search { part, found: None };
    let _ = unsafe { EnumWindows(Some(visit), LPARAM(&raw mut search as isize)) };
    search.found
}

/// 最後に何かが入力された時刻（起動からのミリ秒）
fn last_input() -> u32 {
    let mut info = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    let _ = unsafe { GetLastInputInfo(&mut info) };
    info.dwTime
}

/// 送る直前の時刻を返す。実物のキーボードと同じく、位置の番号も付ける
fn send_key(vk: u16, up: bool) -> f64 {
    let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) } as u16;
    let flags = KEYEVENTF_SCANCODE | if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) };
    let ki = KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, ..Default::default() };
    let input = INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki } };
    let at = now_sec();
    unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
    at
}

/// 既定の出力に流れている音を、時刻つきで録る。戻り値は (時刻, その1ミリ秒の最大の振れ)
fn record_output(stop: &AtomicBool) -> Result<Vec<(f64, f32)>> {
    let text = |e: wasapi::WasapiError| e.to_string();
    let _ = initialize_mta();
    let device = DeviceEnumerator::new().and_then(|d| d.get_default_device(Direction::Render)).map_err(text)?;
    let mut client = device.get_iaudioclient().map_err(text)?;
    let rate = client.get_mixformat().map_err(text)?.get_samplespersec() as usize;
    let wave = WaveFormat::new(32, 32, SampleType::Float, rate, 2, None);
    let mode = StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 };
    client.initialize_client(&wave, Direction::Capture, mode, None).map_err(text)?;
    let event = client.set_get_eventhandle().map_err(text)?;
    let capture = client.get_audiocaptureclient().map_err(text)?;
    client.start_stream().map_err(text)?;
    let block = rate / 1000;
    let mut data = vec![0u8; client.get_buffer_size().map_err(text)? as usize * 8];
    let mut peaks = Vec::new();
    while !stop.load(Ordering::Relaxed) {
        let _ = event.wait_for_event(50);
        while let Some(frames) = capture.get_next_packet_size().map_err(text)?.filter(|n| *n > 0) {
            data.resize(data.len().max(frames as usize * 8), 0);
            let (got, info) = capture.read_from_device(&mut data).map_err(text)?;
            let start = info.timestamp as f64 / 1e7;
            for (i, chunk) in data[..got as usize * 8].chunks(block * 8).enumerate() {
                let peak = chunk.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b).abs()).fold(0.0, f32::max);
                peaks.push((start + (i * block) as f64 / rate as f64, peak));
            }
        }
    }
    let _ = client.stop_stream();
    Ok(peaks)
}

struct Press {
    at: f64,
    sound_ms: Option<f64>,
    screen_ms: Option<f64>,
}

/// 打鍵の後、直前の静かな値からはっきり変わった最初の時刻
fn first_change(series: &[(f64, f32)], at: f64, until: f64, threshold: f32) -> Option<f64> {
    let start = series.partition_point(|(t, _)| *t < at);
    let before = series[..start].iter().rev().take(5).map(|(_, v)| *v).collect::<Vec<_>>();
    if before.is_empty() {
        return None;
    }
    let base = before.iter().sum::<f32>() / before.len() as f32;
    series[start..].iter().take_while(|(t, _)| *t < until).find(|(_, v)| (v - base).abs() > threshold).map(|(t, _)| (t - at) * 1000.0)
}

fn summary(name: &str, values: impl Iterator<Item = Option<f64>>) -> String {
    let all: Vec<Option<f64>> = values.collect();
    let mut v: Vec<f64> = all.iter().flatten().copied().collect();
    if v.is_empty() {
        return format!("{name}: 1回も拾えなかった（{}回中）", all.len());
    }
    v.sort_by(f64::total_cmp);
    let at = |q: f64| v[((v.len() - 1) as f64 * q).round() as usize];
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    format!("{name}: 中央 {:.1} / 平均 {mean:.1} / 10% {:.1} / 90% {:.1} ms（{}/{}回）", at(0.5), at(0.1), at(0.9), v.len(), all.len())
}

fn run() -> Result<()> {
    let args = args()?;
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) }.map_err(|e| e.to_string())?;
    let idle_ms = unsafe { GetTickCount() }.wrapping_sub(last_input());
    if idle_ms < args.idle_sec * 1000 {
        return Err(format!("持ち主が操作中のようなので始めない（最後の入力から {:.0} 秒）", idle_ms as f64 / 1000.0));
    }
    let hwnd = find_window(&args.title).ok_or("窓が見つからない")?;
    let mut client = RECT::default();
    unsafe { GetClientRect(hwnd, &mut client) }.map_err(|e| e.to_string())?;
    let mut origin = POINT::default();
    let _ = unsafe { ClientToScreen(hwnd, &mut origin) };
    let [x, y, w, h] = args.area;
    let area = RECT { left: origin.x + x, top: origin.y + y, right: origin.x + x + w, bottom: origin.y + y + h };
    let _ = unsafe { SetForegroundWindow(hwnd) };
    std::thread::sleep(Duration::from_millis(500));

    let stop = Arc::new(AtomicBool::new(false));
    let (a, b) = (stop.clone(), stop.clone());
    let sound = std::thread::spawn(move || record_output(&a));
    let video = std::thread::spawn(move || screen::watch(area, &b));
    std::thread::sleep(Duration::from_millis(700));

    let mut presses = Vec::new();
    let mut stopped = None;
    for i in 0..args.count {
        // ほかの窓に打鍵を送らない。持ち主が触ったら、すぐやめる
        if unsafe { GetForegroundWindow() } != hwnd {
            stopped = Some("窓が前になくなった");
            break;
        }
        let at = send_key(args.key, false);
        std::thread::sleep(Duration::from_millis(60));
        send_key(args.key, true);
        let mine = last_input();
        // 画面の更新と同じ周期にそろわないように、間隔をずらす
        std::thread::sleep(Duration::from_millis(440 + (i as u64 * 37) % 101));
        presses.push(at);
        if last_input() != mine {
            stopped = Some("持ち主が操作を始めた");
            break;
        }
    }
    stop.store(true, Ordering::Relaxed);
    let sound = sound.join().map_err(|_| "録音が落ちた")??;
    let (video, monitor) = video.join().map_err(|_| "取り込みが落ちた")??;
    let results: Vec<Press> = presses
        .iter()
        .map(|&at| Press { at, sound_ms: first_change(&sound, at, at + 0.35, 0.01), screen_ms: first_change(&video, at, at + 0.35, 6.0) })
        .collect();

    println!("窓: {}x{}  画面: {monitor}", client.right, client.bottom);
    println!("{}", summary("打鍵→音", results.iter().map(|p| p.sound_ms)));
    println!("{}", summary("打鍵→画面", results.iter().map(|p| p.screen_ms)));
    if let Some(why) = stopped {
        println!("途中でやめた: {why}");
    }
    if let Some(path) = args.out {
        let cell = |v: Option<f64>| v.map(|v| format!("{v:.2}")).unwrap_or_default();
        let rows: String = results.iter().map(|p| format!("{:.4},{},{}\n", p.at, cell(p.sound_ms), cell(p.screen_ms))).collect();
        std::fs::write(path, format!("at_sec,sound_ms,screen_ms\n{rows}")).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::first_change;

    #[test]
    fn finds_the_first_clear_change_after_the_press() {
        let series: Vec<(f64, f32)> = (0..100).map(|i| (i as f64 / 1000.0, if i >= 57 { 0.5 } else { 0.001 })).collect();
        assert!((first_change(&series, 0.0405, 0.09, 0.01).unwrap() - 16.5).abs() < 1e-6);
        assert_eq!(first_change(&series, 0.0405, 0.05, 0.01), None);
        // もう変わった後なら、変化とはみなさない
        assert_eq!(first_change(&series, 0.07, 0.09, 0.01), None);
    }
}
