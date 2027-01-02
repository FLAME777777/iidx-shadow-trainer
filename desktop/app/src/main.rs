#![windows_subsystem = "windows"]

mod archives;
mod key_sounds;
mod links;
mod movies;
mod pads;
mod settings;
mod songs;
mod window;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use key_sounds::{KeySounds, Lanes, Plan, PlanClock, Presses};
use movies::{Movies, Room};
use pads::Pads;
use serde::{Deserialize, Serialize};
use settings::Settings;
use shadow_core::clock::now_sec;
use shadow_core::input::{Change, Input, InputEvent, is_in_front, is_seen_in_front};
use shadow_core::mixer::{Clip, Command, Play};
use shadow_core::single::claim;
use shadow_core::sound::{Mode, Player, Sound, default_device_id};
use songs::Songs;
use tauri::ipc::{Channel, InvokeBody, Request};
use tauri::{Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use window::Keeper;

/// 画面へ送る知らせ
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "kind")]
enum Message {
    Key {
        scan: u16,
        down: bool,
        at_sec: f64,
    },
    Button {
        button: u16,
        down: bool,
        at_sec: f64,
    },
    Axis {
        axis: u8,
        value: f32,
        at_sec: f64,
    },
    /// 使うコントローラーが変わった。名前がなければ、つながっていない
    Pad {
        name: Option<String>,
        buttons: u16,
        axes: u8,
        at_sec: f64,
    },
    /// 窓を閉じようとしている
    Closing,
    /// ほかの窓へ切り替えた
    Left,
}

#[derive(Default)]
struct Live {
    keys: KeySounds,
    player: Option<Player>,
    channel: Option<Channel<Message>>,
}

struct App {
    live: Arc<RwLock<Live>>,
    pads: Arc<Mutex<Pads>>,
    sound: Mutex<Option<Sound>>,
    /// 機器を開き直したときに、入れ直す
    clips: Mutex<HashMap<usize, Clip>>,
    /// 音を混ぜるスレッドの中で片付けが走らないよう、少しの間だけ持っておく
    retired: Mutex<Vec<(f64, Clip)>>,
}

const RETIRE_SEC: f64 = 2.0;

type Done<T = ()> = Result<T, String>;
fn text(e: impl ToString) -> String {
    e.to_string()
}

fn pad_message(pads: &Pads, at_sec: f64) -> Message {
    let pad = pads.current();
    Message::Pad { name: pad.map(|p| p.name.clone()), buttons: pad.map_or(0, |p| p.buttons), axes: pad.map_or(0, |p| p.axes), at_sec }
}

fn handler(live: Arc<RwLock<Live>>, pads: Arc<Mutex<Pads>>) -> impl FnMut(InputEvent) + Send + 'static {
    let mut presses = Presses::default();
    move |InputEvent { change, at_sec }| {
        let (Ok(live), Ok(mut pads)) = (live.read(), pads.lock()) else { return };
        // 離したことと抜き差しは、窓が裏に回った後でも伝える
        let starts = matches!(change, Change::Key { down: true, .. } | Change::Button { down: true, .. } | Change::Axis { .. });
        if starts && !is_in_front() {
            return;
        }
        let send = |message| {
            if let Some(channel) = &live.channel {
                let _ = channel.send(message);
            }
        };
        if pads.note(&change) {
            presses = Presses::default();
            // 残った機器に替わる前に、抜けたことを伝える。再生は、そこで止まる
            if matches!(change, Change::PadOff { .. }) && pads.current().is_some() {
                send(Message::Pad { name: None, buttons: 0, axes: 0, at_sec });
            }
            send(pad_message(&pads, at_sec));
        }
        if !pads.uses(&change) {
            return;
        }
        // 音を先に。画面へ伝えるのは後でよい
        if let Some(lane) = presses.press(&live.keys.lanes, &change, at_sec)
            && let Some(player) = &live.player
            && let Some((plan, clip, speed)) = player.heard_at(at_sec).and_then(|heard| live.keys.sound(lane, heard))
        {
            player.press(clip, plan.bus, plan.gain, speed, at_sec);
        }
        match change {
            Change::Key { scan, down } => send(Message::Key { scan, down, at_sec }),
            Change::Button { button, down, .. } => send(Message::Button { button, down, at_sec }),
            Change::Axis { axis, value, .. } => send(Message::Axis { axis, value, at_sec }),
            Change::PadOn { .. } | Change::PadOff { .. } => {}
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SoundInfo {
    mode: &'static str,
    device: String,
    rate: u32,
    /// 今書いた音が聞こえるまでの、並んでいる量（秒）
    lead_sec: f64,
}

#[tauri::command]
fn sound_open(app: State<App>, mode: &str) -> Done<SoundInfo> {
    let mode = if mode == "exclusive" { Mode::Exclusive } else { Mode::SharedLow };
    let mut slot = app.sound.lock().map_err(text)?;
    app.live.write().map_err(text)?.player = None;
    // 占有したまま、同じ機器を開き直すことはできない
    *slot = None;
    let sound = Sound::open(mode, None)?;
    let player = sound.player();
    for (&id, clip) in app.clips.lock().map_err(text)?.iter() {
        player.send(Command::Load { id, clip: clip.clone() });
    }
    app.live.write().map_err(text)?.player = Some(player);
    let o = &sound.opened;
    let info = SoundInfo {
        mode: if o.mode == Mode::Exclusive { "exclusive" } else { "shared" },
        device: o.device.clone(),
        rate: o.rate,
        lead_sec: 2.0 * o.period as f64 / o.rate as f64,
    };
    *slot = Some(sound);
    Ok(info)
}

/// 占有をやめて、ほかのアプリやリプレイの音を通す
#[tauri::command]
fn sound_close(app: State<App>) -> Done {
    app.live.write().map_err(text)?.player = None;
    *app.sound.lock().map_err(text)? = None;
    Ok(())
}

/// 音を1つ覚える。中身は、左右の順の f32 をそのまま並べたもの
#[tauri::command]
fn sound_load(app: State<App>, request: Request) -> Done {
    let number = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<usize>().ok());
    let (Some(id), Some(rate)) = (number("sound-id"), number("sound-rate")) else { return Err("音の番号がない".into()) };
    let InvokeBody::Raw(bytes) = request.body() else { return Err("音の中身がない".into()) };
    let samples: Vec<f32> = bytes.as_chunks::<4>().0.iter().map(|b| f32::from_le_bytes(*b)).collect();
    let clip = Clip { samples: samples.into(), rate: rate as u32 };
    app.clips.lock().map_err(text)?.insert(id, clip.clone());
    // 開いていなければ、開いたときに入る
    if let Some(player) = &app.live.read().map_err(text)?.player {
        player.send(Command::Load { id, clip });
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "kind")]
enum Order {
    Play { voice: u32, clip: usize, bus: u32, gain: f32, at_sec: f64, speed: f64, offset_sec: f64 },
    Stop { voice: u32, at_sec: Option<f64> },
    Gain { bus: u32, gain: f32 },
    Unload { clip: usize },
}

/// `at_sec` は、`clock` の heard と同じ目盛り
#[tauri::command]
fn sound_send(app: State<App>, orders: Vec<Order>) -> Done {
    let slot = app.sound.lock().map_err(text)?;
    let frame = |sec: f64| (sec * slot.as_ref().map_or(0, |s| s.opened.rate) as f64).round().max(0.0) as u64;
    let player = slot.as_ref().map(Sound::player);
    for order in orders {
        let command = match order {
            Order::Play { voice, clip, bus, gain, at_sec, speed, offset_sec } => {
                Command::Play(Play { voice, clip, bus, gain, at: Some(frame(at_sec)), speed, offset_sec, pressed_sec: None })
            }
            Order::Stop { voice, at_sec } => Command::Stop { voice, at: at_sec.map(frame) },
            Order::Gain { bus, gain } => {
                if let Some(plan) = &mut app.live.write().map_err(text)?.keys.plan
                    && plan.bus == bus
                {
                    plan.gain = gain;
                }
                Command::Gain { bus, gain }
            }
            Order::Unload { clip } => {
                let mut retired = app.retired.lock().map_err(text)?;
                let now = now_sec();
                retired.retain(|(at, _)| now - at < RETIRE_SEC);
                retired.extend(app.clips.lock().map_err(text)?.remove(&clip).map(|c| (now, c)));
                Command::Unload { id: clip }
            }
        };
        if let Some(player) = &player {
            player.send(command);
        }
    }
    Ok(())
}

#[tauri::command]
fn key_lanes(app: State<App>, lanes: Lanes) -> Done {
    app.live.write().map_err(text)?.keys.lanes = lanes;
    Ok(())
}

#[tauri::command]
fn key_plan(app: State<App>, plan: Option<Plan>) -> Done {
    app.live.write().map_err(text)?.keys.plan = plan;
    Ok(())
}

#[tauri::command]
fn key_clock(app: State<App>, clock: Option<PlanClock>) -> Done {
    app.live.write().map_err(text)?.keys.clock = clock;
    Ok(())
}

/// 画面が開くたびに、前の画面が残した音と割り当てを捨てる
#[tauri::command]
fn begin(app: State<App>) -> Done {
    *app.live.write().map_err(text)? = Live::default();
    *app.sound.lock().map_err(text)? = None;
    app.clips.lock().map_err(text)?.clear();
    Ok(())
}

#[tauri::command]
fn listen(app: State<App>, channel: Channel<Message>) -> Done {
    // 先につないであった機器は、ここで伝える
    let _ = channel.send(pad_message(&*app.pads.lock().map_err(text)?, now_sec()));
    app.live.write().map_err(text)?.channel = Some(channel);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Clock {
    now_sec: f64,
    heard_sec: Option<f64>,
    /// 叩いてから鳴るまでの見積もり（秒）
    latencies: Vec<f32>,
    glitches: u64,
    /// 出力先が消えた
    lost: bool,
}

#[tauri::command]
fn clock(app: State<App>) -> Done<Clock> {
    let slot = app.sound.lock().map_err(text)?;
    let now_sec = now_sec();
    let sound = slot.as_ref();
    Ok(Clock {
        now_sec,
        heard_sec: sound.and_then(|s| s.player().heard_at(now_sec)),
        latencies: sound.map(Sound::take_latencies).unwrap_or_default(),
        glitches: sound.map(Sound::glitches).unwrap_or_default(),
        lost: sound.is_some_and(Sound::lost),
    })
}

/// Windows で選ばれている出力が、開いている機器と違うか
#[tauri::command]
fn sound_moved(app: State<App>) -> Done<bool> {
    let slot = app.sound.lock().map_err(text)?;
    Ok(slot.as_ref().is_some_and(|s| default_device_id().is_some_and(|id| id != s.opened.device_id)))
}

/// 記録などの置き場所。自動の検証では、本物と混ざらない場所に替える
fn data_folder(app: &tauri::App) -> tauri::Result<PathBuf> {
    std::env::var_os("SHADOW_TRAINER_DATA").map_or_else(|| app.path().app_local_data_dir(), |v| Ok(v.into()))
}

/// 遊んでいる途中なら、画面が記録を残してから閉じる。画面が固まっていても、待つのは3秒まで
fn ask_to_close(window: WebviewWindow) {
    let app = window.state::<App>();
    let asked = app.live.read().is_ok_and(|live| live.channel.as_ref().is_some_and(|c| c.send(Message::Closing).is_ok()));
    std::thread::spawn(move || {
        if asked {
            std::thread::sleep(Duration::from_secs(3));
        }
        let _ = window::window_quit(window);
    });
}

/// 窓が前面から外れたかを数える。前面の窓がどれでもない一瞬があるので、続けて2回外れて初めて、外れたとみなす
struct Front(u8);

impl Front {
    /// 前面から外れたと分かった、その1回だけ true
    fn left(&mut self, in_front: bool) -> bool {
        self.0 = if in_front { 0 } else { (self.0 + 1).min(3) };
        self.0 == 2
    }
}

/// 窓が前面から外れたら、画面へ知らせる。最小化しても WebView2 の画面は隠れたことにならないので、Windows に聞く
fn watch_front(live: Arc<RwLock<Live>>) {
    std::thread::spawn(move || {
        // 一度も前面に出ていなければ、外れたことにしない
        let mut front = Front(3);
        loop {
            std::thread::sleep(Duration::from_millis(100));
            if front.left(is_seen_in_front())
                && let Ok(live) = live.read()
                && let Some(channel) = &live.channel
            {
                let _ = channel.send(Message::Left);
            }
        }
    });
}

fn main() {
    let live = Arc::new(RwLock::new(Live::default()));
    let pads = Arc::new(Mutex::new(Pads::default()));
    let app = App { live: live.clone(), pads: pads.clone(), sound: Mutex::default(), clips: Mutex::default(), retired: Mutex::default() };
    tauri::Builder::default()
        .manage(app)
        .setup(move |app| {
            let data = data_folder(app)?;
            let Some(first) = claim(&data) else { std::process::exit(0) };
            let keeper = Keeper::new(&data);
            app.manage(Settings::open(&data));
            watch_front(live.clone());
            let movies = Movies::open(&data, app.path().resource_dir()?.join("ffmpeg").join("ffmpeg.exe"), Room::from_env());
            movies.start();
            app.manage(movies.clone());
            app.manage(Songs::open(&data, movies));
            app.manage(links::Links::default());
            // 窓の部品もキーボードの Raw Input を登録する。1つのアプリに登録先は1つだけで、後から登録したほうが残る
            app.manage(Input::start(handler(live, pads))?);
            let mut window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("desktop.html".into()))
                .title("Shadow Trainer")
                .inner_size(1280.0, 720.0)
                .data_directory(data);
            let aside = std::env::var_os("SHADOW_TRAINER_ASIDE").is_some();
            if aside {
                // 自動の検証が、PC を使っている人の邪魔をしないように、画面の外で開く
                window = window.focused(false).skip_taskbar(true).position(-20_000.0, 0.0);
            }
            // 大きさと場所が決まるまで見せない
            let window = window.visible(false).build()?;
            if !aside {
                keeper.restore(&window)?;
            }
            app.manage(keeper);
            window.show()?;
            let handle = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    ask_to_close(handle.clone());
                }
            });
            first.listen(move || {
                let _ = window.unminimize();
                let _ = window.set_focus();
            });
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("songs", |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(app.state::<Songs>().serve(request.uri().path())));
        })
        .invoke_handler(tauri::generate_handler![
            begin,
            settings::settings_load,
            settings::settings_save,
            sound_open,
            sound_close,
            sound_load,
            sound_send,
            sound_moved,
            key_lanes,
            key_plan,
            key_clock,
            listen,
            clock,
            songs::song_folders,
            songs::song_folder_pick,
            songs::song_folder_forget,
            songs::song_scan,
            songs::song_names,
            links::link_fetch,
            links::link_cancel,
            links::link_open,
            links::archive_unpack,
            movies::movies_set,
            movies::movies_state,
            movies::movie_convert,
            window::window_fullscreen,
            window::window_quit
        ])
        .run(tauri::generate_context!())
        .expect("窓を開けませんでした");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaving_is_told_once_after_two_looks() {
        let mut front = Front(3);
        let told: Vec<bool> = [false, false, true, false, true, false, false, false, true, false, false].map(|f| front.left(f)).to_vec();
        assert_eq!(told, [false, false, false, false, false, false, true, false, false, false, true]);
    }

    #[test]
    fn messages_use_the_names_the_page_reads() {
        let json = |m| serde_json::to_string(&m).unwrap();
        assert_eq!(json(Message::Key { scan: 0x2c, down: true, at_sec: 1.5 }), r#"{"kind":"key","scan":44,"down":true,"atSec":1.5}"#);
        assert_eq!(json(pad_message(&Pads::default(), 1.0)), r#"{"kind":"pad","name":null,"buttons":0,"axes":0,"atSec":1.0}"#);
        let order = r#"{"kind":"play","voice":1,"clip":2,"bus":3,"gain":0.5,"atSec":1.0,"speed":1.0,"offsetSec":0}"#;
        assert!(matches!(serde_json::from_str(order), Ok(Order::Play { clip: 2, .. })));
        assert!(matches!(serde_json::from_str(r#"{"kind":"stop","voice":1,"atSec":null}"#), Ok(Order::Stop { at_sec: None, .. })));
    }
}
