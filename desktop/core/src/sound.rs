use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::JoinHandle;

use rtrb::{Producer, RingBuffer};
use wasapi::{AudioClient, DeviceEnumerator, Direction, SampleType, StreamMode, TimingMode, WaveFormat};
use windows::Win32::System::Threading::{AvRevertMmThreadCharacteristics, AvSetMmThreadCharacteristicsW};
use windows::core::w;

use crate::clock::now_sec;
use crate::mixer::{Command, Mixer, Play};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// 機器を占有する。遅れがいちばん小さいが、ほかのアプリの音は止まる
    Exclusive,
    /// ほかのアプリと一緒に、機器が許すいちばん小さい刻みで鳴らす
    SharedLow,
    /// ふつうの共有
    Shared,
}

#[derive(Clone, Debug)]
pub struct Opened {
    pub mode: Mode,
    pub device: String,
    pub device_id: String,
    pub rate: u32,
    /// 一度に書く量（フレーム）
    pub period: u32,
    /// 書いてから鳴り始めるまでに、先に並んでいる量（フレーム）
    pub buffer: u32,
    pub bits: u16,
}

struct Shared {
    commands: Mutex<Producer<Command>>,
    /// 今聞こえている所（秒）と、共通の時刻との差。f64 のビット列
    offset: AtomicU64,
    /// 叩いた時刻から、その音が機器から出るまでの見積もり（秒）
    latencies: Mutex<Vec<f32>>,
    glitches: AtomicU64,
    stop: AtomicBool,
    /// 機器が抜けるなどして、鳴らせなくなった
    lost: AtomicBool,
}

pub struct Sound {
    shared: Arc<Shared>,
    pub opened: Opened,
    thread: Option<JoinHandle<()>>,
}

/// 入力の側へ渡す、鳴らすためだけの持ち手
#[derive(Clone)]
pub struct Player(Arc<Shared>);

impl Player {
    pub fn send(&self, command: Command) -> bool {
        self.0.commands.lock().is_ok_and(|mut p| p.push(command).is_ok())
    }

    pub fn press(&self, clip: usize, bus: u32, gain: f32, speed: f64, pressed_sec: f64) {
        self.send(Command::Play(Play { voice: 0, clip, bus, gain, at: None, speed, offset_sec: 0.0, pressed_sec: Some(pressed_sec) }));
    }

    /// 共通の時刻 `at_sec` に聞こえている、出力の時刻（秒）。始まる前は None
    pub fn heard_at(&self, at_sec: f64) -> Option<f64> {
        let offset = f64::from_bits(self.0.offset.load(Ordering::Acquire));
        offset.is_finite().then_some(at_sec + offset)
    }
}

impl Sound {
    /// 望んだ方法で開けなければ、順に緩い方法で開く
    /// `device` は機器の名前の一部。なければ、Windows で選ばれている機器
    pub fn open(wanted: Mode, device: Option<&str>) -> Result<Self, String> {
        let modes = [Mode::Exclusive, Mode::SharedLow, Mode::Shared];
        let mut last = String::new();
        for mode in modes.into_iter().skip_while(|m| *m != wanted) {
            match Self::open_as(mode, device.map(str::to_owned)) {
                Ok(sound) => return Ok(sound),
                Err(e) => last = format!("{mode:?}: {e}"),
            }
        }
        Err(last)
    }

    fn open_as(mode: Mode, device: Option<String>) -> Result<Self, String> {
        let (producer, mut consumer) = RingBuffer::new(8192);
        let shared = Arc::new(Shared {
            commands: Mutex::new(producer),
            offset: AtomicU64::new(f64::NAN.to_bits()),
            latencies: Mutex::new(Vec::with_capacity(4096)),
            glitches: AtomicU64::new(0),
            stop: AtomicBool::new(false),
            lost: AtomicBool::new(false),
        });
        let (ready, opened) = mpsc::channel();
        let state = shared.clone();
        let thread = std::thread::Builder::new()
            .name("sound".into())
            .spawn(move || {
                crate::init_com();
                let stream = match Stream::open(mode, device.as_deref()) {
                    Ok(stream) => stream,
                    Err(e) => return drop(ready.send(Err(e))),
                };
                let _ = ready.send(Ok(stream.opened.clone()));
                if let Err(e) = stream.run(&state, &mut consumer) {
                    eprintln!("sound: {e}");
                    state.lost.store(true, Ordering::Relaxed);
                }
            })
            .map_err(|e| e.to_string())?;
        let opened = opened.recv().map_err(|e| e.to_string())??;
        Ok(Self { shared, opened, thread: Some(thread) })
    }

    pub fn player(&self) -> Player {
        Player(self.shared.clone())
    }

    /// もう鳴らせない。開き直しがいる
    pub fn lost(&self) -> bool {
        self.shared.lost.load(Ordering::Relaxed)
    }

    /// 前に呼んでからの、叩いた音の遅れの見積もり（秒）
    pub fn take_latencies(&self) -> Vec<f32> {
        self.shared.latencies.lock().map(|mut l| std::mem::take(&mut *l)).unwrap_or_default()
    }

    /// 書き込みが間に合わなかった回数
    pub fn glitches(&self) -> u64 {
        self.shared.glitches.load(Ordering::Relaxed)
    }
}

impl Drop for Sound {
    fn drop(&mut self) {
        self.shared.stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

struct Stream {
    client: AudioClient,
    opened: Opened,
    format: Format,
}

#[derive(Clone, Copy)]
enum Format {
    Float,
    /// 32ビットの入れ物の、上から詰めた整数
    Int32,
    Int16,
}

impl Format {
    fn write(self, samples: &[f32], out: &mut Vec<u8>) {
        out.clear();
        for &s in samples {
            let s = s.clamp(-1.0, 1.0);
            match self {
                Format::Float => out.extend_from_slice(&s.to_le_bytes()),
                Format::Int32 => out.extend_from_slice(&((s as f64 * i32::MAX as f64) as i32).to_le_bytes()),
                Format::Int16 => out.extend_from_slice(&((s * i16::MAX as f32) as i16).to_le_bytes()),
            }
        }
    }
}

const FORMATS: [(usize, usize, SampleType, Format); 4] = [
    (32, 32, SampleType::Float, Format::Float),
    (32, 32, SampleType::Int, Format::Int32),
    (32, 24, SampleType::Int, Format::Int32),
    (16, 16, SampleType::Int, Format::Int16),
];

/// これより小さい刻みは、重い瞬間に途切れやすい（100ナノ秒単位）
const SMALLEST_PERIOD_HNS: i64 = 26_667;

/// 使える出力の名前
pub fn output_names() -> Vec<String> {
    let all = DeviceEnumerator::new().and_then(|d| d.get_device_collection(Direction::Render));
    all.map(|all| all.into_iter().flatten().filter_map(|d| d.get_friendlyname().ok()).collect()).unwrap_or_default()
}

/// 音を出す機器。`name` は名前の一部で、なければ Windows で選ばれているもの
pub fn output_device(name: Option<&str>) -> Result<wasapi::Device, String> {
    let text = |e: wasapi::WasapiError| e.to_string();
    let devices = DeviceEnumerator::new().map_err(text)?;
    let Some(name) = name else { return devices.get_default_device(Direction::Render).map_err(text) };
    let all = devices.get_device_collection(Direction::Render).map_err(text)?;
    all.into_iter().flatten().find(|d| d.get_friendlyname().is_ok_and(|n| n.contains(name))).ok_or("その名前の機器がない".into())
}

/// Windows で選ばれている出力の番号
pub fn default_device_id() -> Option<String> {
    output_device(None).ok()?.get_id().ok()
}

impl Stream {
    fn open(mode: Mode, device: Option<&str>) -> Result<Self, String> {
        let text = |e: wasapi::WasapiError| e.to_string();
        let device = output_device(device)?;
        let name = device.get_friendlyname().unwrap_or_default();
        let device_id = device.get_id().unwrap_or_default();
        let mut client = device.get_iaudioclient().map_err(text)?;
        let mix = client.get_mixformat().map_err(text)?;
        let rate = mix.get_samplespersec();
        let mut format = Format::Float;
        let mut bits = 32;
        let period = match mode {
            Mode::Exclusive => {
                let mut opened = Err("使える音の形式がない".to_string());
                for (store, valid, kind, f) in FORMATS {
                    let wave = WaveFormat::new(store, valid, kind, rate as usize, 2, None);
                    // 失敗した後の client は使い回せない
                    client = device.get_iaudioclient().map_err(text)?;
                    opened = client
                        .calculate_aligned_period_near(SMALLEST_PERIOD_HNS, Some(128), &wave)
                        .and_then(|period_hns| client.initialize_client(&wave, Direction::Render, StreamMode::EventsExclusive { period_hns }, None))
                        .map_err(text);
                    if opened.is_ok() {
                        (format, bits) = (f, valid as u16);
                        break;
                    }
                }
                opened?;
                client.get_buffer_size().map_err(text)?
            }
            Mode::SharedLow => {
                // この開き方は、Windows が混ぜるときの形式しか受け付けない
                if mix.get_nchannels() != 2 || mix.get_bitspersample() != 32 {
                    return Err("機器の形式が合わない".into());
                }
                let periods = client.get_shared_mode_engine_period(&mix).map_err(text)?;
                client.initialize_shared_audio_stream(&mix, TimingMode::Events, periods.min).map_err(text)?;
                periods.min
            }
            Mode::Shared => {
                let wave = WaveFormat::new(32, 32, SampleType::Float, rate as usize, 2, None);
                client
                    .initialize_client(&wave, Direction::Render, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 0 }, None)
                    .map_err(text)?;
                let (default, _) = client.get_device_period().map_err(text)?;
                (default as f64 * rate as f64 / 1e7).round() as u32
            }
        };
        let buffer = client.get_buffer_size().map_err(text)?;
        Ok(Self { client, format, opened: Opened { mode, device: name, device_id, rate, period, buffer, bits } })
    }

    fn run(self, state: &Shared, commands: &mut rtrb::Consumer<Command>) -> Result<(), String> {
        let text = |e: wasapi::WasapiError| e.to_string();
        let Self { client, opened, format } = self;
        let rate = opened.rate as f64;
        let event = client.set_get_eventhandle().map_err(text)?;
        let render = client.get_audiorenderclient().map_err(text)?;
        let clock = client.get_audioclock().map_err(text)?;
        let units = clock.get_frequency().map_err(text)? as f64;
        // 音声用の優先度。取れなくても鳴る
        let mut task = 0;
        let priority = unsafe { AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut task) };

        // 出力の時刻は、共通の時刻とほぼ同じ所から数える。開き直しても、時刻が戻らない
        let first = (now_sec() * rate) as u64;
        let mut mixer = Mixer::new(opened.rate, first + opened.period as u64);
        let mut samples = vec![0f32; opened.buffer as usize * 2];
        let mut bytes = Vec::with_capacity(samples.len() * 4);
        let mut pressed: Vec<f64> = Vec::with_capacity(64);
        let exclusive = opened.mode == Mode::Exclusive;
        // 始める前に1回分を無音で埋める。共有では、並べる量を1刻みに抑えて遅れを増やさない
        render.write_to_device(&vec![0; opened.period as usize * client_frame_bytes(format)], None).map_err(text)?;
        let mut written = first + opened.period as u64;
        client.start_stream().map_err(text)?;
        let mut last_woke = now_sec();
        while !state.stop.load(Ordering::Relaxed) {
            if event.wait_for_event(1000).is_err() {
                state.glitches.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            let queued = if exclusive { 0 } else { client.get_current_padding().map_err(text)? };
            let room = if exclusive { opened.period } else { opened.period.saturating_sub(queued) };
            if room == 0 {
                continue;
            }
            // 次の合図までに書けていなければ、途切れている
            let woke = now_sec();
            if woke - last_woke > opened.period as f64 / rate * 1.9 {
                state.glitches.fetch_add(1, Ordering::Relaxed);
            }
            last_woke = woke;
            pressed.clear();
            while let Ok(command) = commands.pop() {
                if let Command::Play(Play { pressed_sec: Some(at), .. }) = command {
                    pressed.push(at);
                }
                mixer.apply(command);
            }
            let out = &mut samples[..room as usize * 2];
            mixer.render(out);
            format.write(out, &mut bytes);
            render.write_to_device(&bytes, None).map_err(text)?;

            let (position, at_100ns) = clock.get_position().map_err(text)?;
            if position > 0 {
                let offset = first as f64 / rate + position as f64 / units - at_100ns as f64 / 1e7;
                state.offset.store(offset.to_bits(), Ordering::Release);
                if !pressed.is_empty()
                    && let Ok(mut latencies) = state.latencies.try_lock()
                {
                    // 今書いた先頭が鳴る時刻 − 叩いた時刻
                    let heard = written as f64 / rate - offset;
                    latencies.extend(pressed.iter().map(|p| (heard - p) as f32));
                }
            }
            written += room as u64;
        }
        let _ = client.stop_stream();
        if let Ok(handle) = priority {
            let _ = unsafe { AvRevertMmThreadCharacteristics(handle) };
        }
        Ok(())
    }
}

fn client_frame_bytes(format: Format) -> usize {
    match format {
        Format::Int16 => 4,
        Format::Float | Format::Int32 => 8,
    }
}
