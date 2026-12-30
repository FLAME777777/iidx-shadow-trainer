//! 無音を「叩いて」、機器から出るまでの見積もりを出す。`cargo run --release --example delay -- exclusive [機器の名前] [大きさ] [秒]`
use shadow_core::clock::now_sec;
use shadow_core::mixer::{Clip, Command};
use shadow_core::sound::{Mode, Sound};
use std::{thread::sleep, time::Duration};

fn main() {
    let mode = match std::env::args().nth(1).as_deref() {
        Some("exclusive") => Mode::Exclusive,
        Some("shared") => Mode::Shared,
        _ => Mode::SharedLow,
    };
    let volume = std::env::args().nth(3).and_then(|v| v.parse().ok()).unwrap_or(0.0);
    let sound = Sound::open(mode, std::env::args().nth(2).as_deref()).expect("音を開けない");
    println!("{:?}", sound.opened);
    let player = sound.player();
    player.send(Command::Load { id: 0, clip: Clip { samples: vec![volume; 4800].into(), rate: sound.opened.rate } });
    sleep(Duration::from_millis(500));
    let seconds: f64 = std::env::args().nth(4).and_then(|v| v.parse().ok()).unwrap_or(3.5);
    let end = now_sec() + seconds;
    for i in 0.. {
        if now_sec() > end {
            break;
        }
        player.press(0, 0, 1.0, 1.0, now_sec());
        sleep(Duration::from_micros(10_000 + i * 37 % 3_000));
    }
    let mut ms: Vec<f32> = sound.take_latencies().iter().map(|s| s * 1000.0).collect();
    ms.sort_by(f32::total_cmp);
    println!(
        "中央 {:.2} 最小 {:.2} 90% {:.2} 最大 {:.2} ms（{}回）途切れ {}",
        ms[ms.len() / 2],
        ms[0],
        ms[ms.len() * 9 / 10],
        ms[ms.len() - 1],
        ms.len(),
        sound.glitches()
    );
}
