//! 合成した打鍵を送り、音が混ざるまでと、画面が変わるまでの時間を測る。
//!
//! measure --title <窓の名前の一部> --key <キー> --area x,y,w,h [--n 40] [--out 結果.csv]
//!
//! measure --wait-idle <秒> <待つ上限の秒>  触られていない時間が続くまで待つ
//!
//! measure --until-touched <秒>  触られたらすぐ 1、時間まで触られなければ 0 で終わる
//! measure --listen <秒>  どの出力に音が流れているかを見る
//! measure --heard  SOUND-001 の検証。聞こえないほど小さな音で、打鍵から音までと、予定の時刻とのずれを録音で測る
//!
//! 音は Windows の出力の録音、画面は画面の取り込みで拾うので、どのアプリも同じ条件で比べられる。
//! 機器を占有する音（排他）は録音できない。スピーカーやモニターの中の遅れも入らない。

mod screen;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use shadow_core::clock::now_sec;
use wasapi::{Direction, SampleType, StreamMode, WaveFormat};
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::ClientToScreen;
use windows::Win32::UI::HiDpi::{DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetProcessDpiAwarenessContext};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, MAPVK_VK_TO_VSC,
    MapVirtualKeyW, SendInput, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClientRect, GetCursorPos, GetForegroundWindow, GetWindowTextW, IsWindowVisible, SetForegroundWindow,
};
use windows::core::BOOL;

const ALT: u16 = 0x12;

type Result<T> = std::result::Result<T, String>;

struct Args {
    title: String,
    key: u16,
    area: [i32; 4],
    count: usize,
    out: Option<String>,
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

/// カーソルの位置。触らなくても信号を送り続ける機器があるので、「最後の入力の時刻」では持ち主の操作を見分けられない
fn cursor() -> (i32, i32) {
    let mut at = POINT::default();
    let _ = unsafe { GetCursorPos(&mut at) };
    (at.x, at.y)
}

/// 自分が送る鍵のほかに、押されている鍵があるか。どの鍵かは残さない
fn other_key_down(mine: u16) -> bool {
    (1..255).any(|vk| vk != mine as i32 && unsafe { GetAsyncKeyState(vk) } < 0)
}

/// 動画などを見ているだけのときに、割り込まないため
fn sound_is_playing() -> bool {
    let stop = Arc::new(AtomicBool::new(false));
    let finish = record_all(&stop);
    std::thread::sleep(Duration::from_millis(1500));
    stop.store(true, Ordering::Relaxed);
    finish().iter().any(|(_, s)| loudest(s) > 0.0005)
}

/// `need` 秒のあいだ触られず、音も鳴っていなければ true。`limit` 秒待ってもだめなら false
fn wait_idle(need: f64, limit: f64) -> bool {
    let began = now_sec();
    let (mut quiet_from, mut last) = (began, cursor());
    while now_sec() - began < limit {
        std::thread::sleep(Duration::from_millis(15));
        let at = cursor();
        if at != last || other_key_down(0) {
            (quiet_from, last) = (now_sec(), at);
        } else if now_sec() - quiet_from >= need {
            if !sound_is_playing() {
                return true;
            }
            quiet_from = now_sec();
        }
    }
    false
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
fn record_output(stop: &AtomicBool, device: Option<&str>) -> Result<Vec<(f64, f32)>> {
    let text = |e: wasapi::WasapiError| e.to_string();
    shadow_core::init_com();
    let device = shadow_core::sound::output_device(device)?;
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

type Series = Vec<(f64, f32)>;

/// すべての出力を録る。アプリごとに出力先が違うことがあるため。止めるまで別のスレッドで続く
fn record_all(stop: &Arc<AtomicBool>) -> impl FnOnce() -> Vec<(String, Series)> + use<> {
    shadow_core::init_com();
    let start = |name: String| {
        let stop = stop.clone();
        std::thread::spawn(move || {
            // 排他で使われている出力は録音できない
            let series = record_output(&stop, Some(&name)).inspect_err(|e| eprintln!("録音 {name}: {e}")).unwrap_or_default();
            (name, series)
        })
    };
    let recordings: Vec<_> = shadow_core::sound::output_names().into_iter().map(start).collect();
    || recordings.into_iter().filter_map(|r| r.join().ok()).collect()
}

fn loudest(series: &Series) -> f32 {
    series.iter().fold(0.0, |m, (_, v)| m.max(*v))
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
    let hwnd = find_window(&args.title).ok_or("窓が見つからない")?;
    let mut client = RECT::default();
    unsafe { GetClientRect(hwnd, &mut client) }.map_err(|e| e.to_string())?;
    let mut origin = POINT::default();
    let _ = unsafe { ClientToScreen(hwnd, &mut origin) };
    let [x, y, w, h] = args.area;
    let area = RECT { left: origin.x + x, top: origin.y + y, right: origin.x + x + w, bottom: origin.y + y + h };
    // Windows は、直前に鍵を送ったプログラムにだけ、窓を前に出すことを許す
    send_key(ALT, false);
    let _ = unsafe { SetForegroundWindow(hwnd) };
    send_key(ALT, true);
    std::thread::sleep(Duration::from_millis(500));

    let stop = Arc::new(AtomicBool::new(false));
    let b = stop.clone();
    let finish = record_all(&stop);
    let video = std::thread::spawn(move || screen::watch(area, &b));
    std::thread::sleep(Duration::from_millis(700));

    let resting = cursor();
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
        // 画面の更新と同じ周期にそろわないように、間隔をずらす
        std::thread::sleep(Duration::from_millis(440 + (i as u64 * 37) % 101));
        presses.push(at);
        if cursor() != resting || other_key_down(args.key) {
            stopped = Some("持ち主が操作を始めた");
            break;
        }
    }
    stop.store(true, Ordering::Relaxed);
    let (output, sound) = finish().into_iter().max_by(|a, b| loudest(&a.1).total_cmp(&loudest(&b.1))).unwrap_or_default();
    let (video, monitor) = video.join().map_err(|_| "取り込みが落ちた")??;
    let results: Vec<Press> = presses
        .iter()
        .map(|&at| Press { at, sound_ms: first_change(&sound, at, at + 0.35, 0.01), screen_ms: first_change(&video, at, at + 0.35, 6.0) })
        .collect();

    println!("窓: {}x{}  画面: {monitor}  音: {output}", client.right, client.bottom);
    println!("{}", summary("打鍵→音", results.iter().map(|p| p.sound_ms)));
    println!("{}", summary("打鍵→画面", results.iter().map(|p| p.screen_ms)));
    if let Some(why) = stopped {
        println!("途中でやめた: {why}");
    }
    if let Some(path) = args.out {
        let cell = |v: Option<f64>| v.map(|v| format!("{v:.2}")).unwrap_or_default();
        let rows: String = results.iter().map(|p| format!("{:.4},{},{}\n", p.at, cell(p.sound_ms), cell(p.screen_ms))).collect();
        let trace = |name: &str, series: &[(f64, f32)]| {
            let rows: String = series.iter().map(|(t, v)| format!("{t:.5},{v:.5}\n")).collect();
            std::fs::write(format!("{path}.{name}.csv"), rows).map_err(|e| e.to_string())
        };
        trace("sound", &sound)?;
        trace("screen", &video)?;
        std::fs::write(&path, format!("at_sec,sound_ms,screen_ms\n{rows}")).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// アプリと同じ入力と音の道を通し、出てくる音を録音で確かめる。人には聞こえない大きさで鳴らす
fn heard() -> Result<bool> {
    use shadow_core::input::{Change, Input};
    use shadow_core::mixer::{Clip, Command, Play};
    use shadow_core::sound::{Mode, Sound};
    const F24: u16 = 0x87;
    const LOUD: f32 = 0.002;
    const COUNT: usize = 100;
    if sound_is_playing() {
        return Err("ほかの音が鳴っている".into());
    }
    let sound = Sound::open(Mode::Shared, None)?;
    let rate = sound.opened.rate;
    let player = sound.player();
    player.send(Command::Load { id: 0, clip: Clip { samples: vec![LOUD; rate as usize / 50].into(), rate } });
    let stop = Arc::new(AtomicBool::new(false));
    let recording = std::thread::spawn({
        let (stop, name) = (stop.clone(), sound.opened.device.clone());
        move || record_output(&stop, Some(&name))
    });
    let hitter = player.clone();
    let scan = unsafe { MapVirtualKeyW(F24 as u32, MAPVK_VK_TO_VSC) } as u16;
    let _input = Input::start(move |e| {
        if matches!(e.change, Change::Key { scan: s, down: true } if s == scan) {
            hitter.press(0, 0, 1.0, 1.0, e.at_sec);
        }
    })?;
    std::thread::sleep(Duration::from_millis(700));
    let mut presses = Vec::new();
    for i in 0..COUNT {
        presses.push(send_key(F24, false));
        std::thread::sleep(Duration::from_millis(20));
        send_key(F24, true);
        std::thread::sleep(Duration::from_micros(80_000 + (i as u64 * 379) % 7000));
    }
    let now = now_sec();
    let ahead = player.heard_at(now).ok_or("時計がまだ動いていない")? - now;
    let mut planned = Vec::new();
    for i in 0..COUNT {
        let at = ((now + ahead + 0.3 + i as f64 * 0.1037) * rate as f64).round() as u64;
        player.send(Command::Play(Play { voice: 0, clip: 0, bus: 0, gain: 1.0, at: Some(at), speed: 1.0, offset_sec: 0.0, pressed_sec: None }));
        planned.push(at as f64 / rate as f64 - ahead);
    }
    std::thread::sleep(Duration::from_secs_f64(0.6 + COUNT as f64 * 0.1037));
    stop.store(true, Ordering::Relaxed);
    let series = recording.join().map_err(|_| "録音が止まった")??;
    let level = |at: f64| series.get(series.partition_point(|(t, _)| *t < at)).map_or(0.0, |(_, v)| *v);
    let mut levels: Vec<f32> = planned.iter().map(|at| level(at + 0.005)).collect();
    levels.sort_by(f32::total_cmp);
    let usual = levels[COUNT / 2];
    println!("録れた大きさ {usual:.5}（鳴らしたのは {LOUD}）");
    // ほかのアプリの音が混ざった分は、大きさが合わないので数えない
    let mine = |v: f32| (usual * 0.7..usual * 1.3).contains(&v);
    let find = |from: f64, until: f64| {
        let part = &series[series.partition_point(|(t, _)| *t < from)..series.partition_point(|(t, _)| *t < until)];
        let first = part.iter().position(|(_, v)| *v > usual / 3.0)?;
        part[first..].iter().skip(1).take(6).all(|(_, v)| mine(*v)).then(|| (part[first].0 - from) * 1000.0)
    };
    let delays: Vec<_> = presses.iter().map(|at| find(*at, at + 0.075)).collect();
    let gaps: Vec<_> = planned.iter().map(|at| find(at - 0.04, at + 0.04).map(|ms| ms - 40.0)).collect();
    println!("{:?}", sound.opened);
    println!("{}", summary("打鍵から音まで", delays.iter().copied()));
    println!("{}", summary("予定の時刻とのずれ", gaps.iter().copied()));
    let mut sorted: Vec<f64> = delays.iter().flatten().copied().collect();
    sorted.sort_by(f64::total_cmp);
    let worst = gaps.iter().flatten().fold(0.0, |m: f64, g| m.max(g.abs()));
    println!("ずれの最大 {worst:.2} ms、途切れ {}", sound.glitches());
    let counted = sorted.len().min(gaps.iter().flatten().count());
    if counted < COUNT * 9 / 10 {
        return Err(format!("ほかの音が混ざって、{counted}回しか数えられなかった"));
    }
    Ok(sorted.first().is_some_and(|ms| *ms >= 5.0) && sorted[sorted.len() / 2] <= 30.0 && worst <= 2.0)
}

fn main() {
    let list: Vec<String> = std::env::args().skip(1).collect();
    if let [flag, need, limit] = list.as_slice()
        && flag == "--wait-idle"
    {
        let idle = wait_idle(need.parse().unwrap_or(60.0), limit.parse().unwrap_or(600.0));
        std::process::exit(if idle { 0 } else { 1 });
    }
    if let [flag, seconds] = list.as_slice()
        && flag == "--until-touched"
    {
        let (until, resting) = (now_sec() + seconds.parse().unwrap_or(60.0), cursor());
        while now_sec() < until {
            if cursor() != resting || other_key_down(0) {
                std::process::exit(1);
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        return;
    }
    if let [flag, seconds] = list.as_slice()
        && flag == "--listen"
    {
        let stop = Arc::new(AtomicBool::new(false));
        let finish = record_all(&stop);
        std::thread::sleep(Duration::from_secs_f64(seconds.parse().unwrap_or(2.0)));
        stop.store(true, Ordering::Relaxed);
        for (name, series) in finish() {
            println!("{name}: {} ms 分、最大 {:.5}", series.len(), loudest(&series));
        }
        return;
    }
    if list == ["--heard"] {
        let ok = heard().unwrap_or_else(|e| {
            eprintln!("{e}");
            false
        });
        println!("{}", if ok { "合格" } else { "不合格" });
        std::process::exit(if ok { 0 } else { 1 });
    }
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
