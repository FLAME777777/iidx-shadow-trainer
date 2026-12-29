#![windows_subsystem = "windows"]

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use shadow_core::clock::now_sec;
use shadow_core::input::{Control, Input, InputEvent};
use shadow_core::mixer::Command;
use shadow_core::sound::{Mode, Player, Sound};
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::{State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// どの入力が、どのレーンか。皿は両方向とも 0
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Mapping {
    /// 仮想キー番号とレーン
    keys: Vec<(u16, u8)>,
    /// ボタン番号とレーン
    buttons: Vec<(u16, u8)>,
    axis: Option<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum Message {
    Lane {
        lane: u8,
        down: bool,
        at_sec: f64,
    },
    /// レーンに使っていない入力も、割り当ての確認に使えるように送る
    Other {
        name: String,
        down: bool,
        at_sec: f64,
    },
}

#[derive(Default)]
struct Live {
    mapping: Mapping,
    player: Option<Player>,
    /// レーンごとに、今叩いたら鳴る音
    sounds: [Option<(usize, f32)>; 8],
    channel: Option<Channel<Message>>,
}

struct App {
    live: Arc<RwLock<Live>>,
    sound: Mutex<Option<Sound>>,
    focused: Arc<AtomicBool>,
    _input: Option<Input>,
}

/// 皿を、向きが変わったら押し直しとして扱う
#[derive(Default)]
struct Scratch {
    last: Option<f32>,
    direction: i8,
    moved_sec: f64,
}

/// これより小さい動きは、揺れとみなす
const AXIS_NOISE: f32 = 0.004;
/// これだけ動かなければ、離したとみなす
const SCRATCH_REST_SEC: f64 = 0.1;

impl Scratch {
    fn turn(&mut self, value: f32, at_sec: f64) -> bool {
        let Some(last) = self.last else {
            self.last = Some(value);
            return false;
        };
        let mut delta = value - last;
        // 端から端へ回り込む
        if delta.abs() > 1.0 {
            delta -= 2.0 * delta.signum();
        }
        if delta.abs() < AXIS_NOISE {
            return false;
        }
        self.last = Some(value);
        let direction = delta.signum() as i8;
        let pressed = direction != self.direction || at_sec - self.moved_sec > SCRATCH_REST_SEC;
        (self.direction, self.moved_sec) = (direction, at_sec);
        pressed
    }
}

fn handler(live: Arc<RwLock<Live>>, focused: Arc<AtomicBool>) -> impl FnMut(InputEvent) + Send + 'static {
    let mut scratch = Scratch::default();
    move |event| {
        let Ok(live) = live.read() else { return };
        // 離したことは、窓が裏に回った後でも伝える
        if event.down && !focused.load(Ordering::Relaxed) {
            return;
        }
        let find = |table: &[(u16, u8)], n: u16| table.iter().find(|(k, _)| *k == n).map(|(_, lane)| *lane);
        let lane = match event.control {
            Control::Key(vk) => find(&live.mapping.keys, vk),
            Control::Button(b) => find(&live.mapping.buttons, b),
            Control::Axis(axis, value) => {
                if live.mapping.axis != Some(axis) || !scratch.turn(value, event.at_sec) {
                    return;
                }
                Some(0)
            }
        };
        // 音を先に。画面へ伝えるのは後でよい
        if event.down
            && let Some(lane) = lane
            && let (Some(player), Some(Some((id, gain)))) = (&live.player, live.sounds.get(lane as usize))
        {
            player.press(*id, *gain, event.at_sec);
        }
        if let Some(channel) = &live.channel {
            let _ = channel.send(match lane {
                Some(lane) => Message::Lane { lane, down: event.down, at_sec: event.at_sec },
                None => Message::Other { name: format!("{:?}", event.control), down: event.down, at_sec: event.at_sec },
            });
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SoundInfo {
    mode: String,
    device: String,
    rate: u32,
    period: u32,
    buffer: u32,
    bits: u16,
}

#[tauri::command]
fn sound_open(app: State<App>, mode: &str) -> Result<SoundInfo, String> {
    let mode = match mode {
        "exclusive" => Mode::Exclusive,
        "sharedLow" => Mode::SharedLow,
        _ => Mode::Shared,
    };
    let mut slot = app.sound.lock().map_err(|e| e.to_string())?;
    if let Ok(mut live) = app.live.write() {
        live.player = None;
    }
    // 占有したまま、同じ機器を開き直すことはできない
    *slot = None;
    let sound = Sound::open(mode)?;
    if let Ok(mut live) = app.live.write() {
        live.player = Some(sound.player());
    }
    let o = sound.opened.clone();
    *slot = Some(sound);
    Ok(SoundInfo { mode: format!("{:?}", o.mode), device: o.device, rate: o.rate, period: o.period, buffer: o.buffer, bits: o.bits })
}

/// 音を1つ覚える。中身は、左右の順の f32 をそのまま並べたもの
#[tauri::command]
fn sound_load(app: State<App>, request: Request) -> Result<(), String> {
    let id = request.headers().get("sound-id").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).ok_or("sound-id")?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err("body".into()) };
    let samples: Vec<f32> = bytes.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect();
    send(&app, Command::Load { id, sample: samples.into() })
}

fn send(app: &State<App>, command: Command) -> Result<(), String> {
    let live = app.live.read().map_err(|e| e.to_string())?;
    let sent = live.player.as_ref().is_some_and(|p| p.send(command));
    if sent { Ok(()) } else { Err("音が開いていない".into()) }
}

/// `at_sec` は、`clock` の heard と同じ目盛り
#[tauri::command]
fn sound_play(app: State<App>, id: usize, gain: f32, at_sec: f64) -> Result<(), String> {
    let rate = app.sound.lock().map_err(|e| e.to_string())?.as_ref().ok_or("音が開いていない")?.opened.rate;
    send(&app, Command::Play { id, gain, at: Some((at_sec * rate as f64).max(0.0) as u64), pressed_sec: None })
}

#[tauri::command]
fn sound_stop(app: State<App>) -> Result<(), String> {
    send(&app, Command::StopAll)
}

#[tauri::command]
fn set_lanes(app: State<App>, mapping: Mapping, sounds: [Option<(usize, f32)>; 8]) -> Result<(), String> {
    let mut live = app.live.write().map_err(|e| e.to_string())?;
    (live.mapping, live.sounds) = (mapping, sounds);
    Ok(())
}

#[tauri::command]
fn listen(app: State<App>, channel: Channel<Message>) -> Result<(), String> {
    app.live.write().map_err(|e| e.to_string())?.channel = Some(channel);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Clock {
    now_sec: f64,
    heard_sec: Option<f64>,
    latencies: Vec<f32>,
    glitches: u64,
}

#[tauri::command]
fn clock(app: State<App>) -> Result<Clock, String> {
    let slot = app.sound.lock().map_err(|e| e.to_string())?;
    let now_sec = now_sec();
    let sound = slot.as_ref();
    Ok(Clock {
        now_sec,
        heard_sec: sound.and_then(|s| s.heard_at(now_sec)),
        latencies: sound.map(Sound::take_latencies).unwrap_or_default(),
        glitches: sound.map(Sound::glitches).unwrap_or_default(),
    })
}

/// 測った結果を、実行ファイルの隣に残す
#[tauri::command]
fn save_report(text: String) -> Result<String, String> {
    let dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("reports"))).ok_or("保存先がない")?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or_default();
    let path = dir.join(format!("report-{secs}.json"));
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(path.display().to_string())
}

fn main() {
    let live = Arc::new(RwLock::new(Live::default()));
    let focused = Arc::new(AtomicBool::new(true));
    let input = Input::start(handler(live.clone(), focused.clone())).inspect_err(|e| eprintln!("input: {e}")).ok();
    let seen = focused.clone();
    tauri::Builder::default()
        .manage(App { live, sound: Mutex::new(None), focused, _input: input })
        .setup(|app| {
            // 測るときは、`shadow-trainer mode=exclusive measures=400` のように渡す
            let query = std::env::args().skip(1).filter(|a| a.chars().all(|c| c.is_ascii_alphanumeric() || c == '=')).collect::<Vec<_>>().join("&");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App(format!("desktop.html?{query}").into()))
                .title("Shadow Trainer Prototype")
                .inner_size(1280.0, 720.0)
                .build()?;
            Ok(())
        })
        .on_window_event(move |_, event| {
            if let WindowEvent::Focused(on) = event {
                seen.store(*on, Ordering::Relaxed);
            }
        })
        .invoke_handler(tauri::generate_handler![sound_open, sound_load, sound_play, sound_stop, set_lanes, listen, clock, save_report])
        .run(tauri::generate_context!())
        .expect("窓を開けませんでした");
}

#[cfg(test)]
mod tests {
    use super::Scratch;

    #[test]
    fn a_turn_is_one_press_until_it_reverses_or_rests() {
        let mut s = Scratch::default();
        let presses: Vec<bool> = [(0.0, 0.0), (0.02, 0.01), (0.04, 0.02), (0.02, 0.03), (0.0, 0.04), (-0.02, 0.3)].map(|(v, t)| s.turn(v, t)).into();
        assert_eq!(presses, [false, true, false, true, false, true]);
    }

    #[test]
    fn going_past_the_end_keeps_the_same_direction() {
        let mut s = Scratch::default();
        s.turn(0.95, 0.0);
        assert!(s.turn(0.99, 0.01));
        assert!(!s.turn(-0.97, 0.02));
    }
}
