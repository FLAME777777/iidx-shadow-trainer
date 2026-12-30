use std::sync::Arc;

/// 左右の順に並んだ音。周波数は出力と違ってもよい
#[derive(Clone)]
pub struct Clip {
    pub samples: Arc<[f32]>,
    pub rate: u32,
}

pub enum Command {
    Load {
        id: usize,
        clip: Clip,
    },
    Unload {
        id: usize,
    },
    Play(Play),
    /// `at` は出力の通し番号（フレーム）。None ならすぐ
    Stop {
        voice: u32,
        at: Option<u64>,
    },
    /// 同じ通り道の、鳴っている音の大きさを変える
    Gain {
        bus: u32,
        gain: f32,
    },
}

#[derive(Clone, Copy)]
pub struct Play {
    pub voice: u32,
    pub clip: usize,
    pub bus: u32,
    pub gain: f32,
    /// 出力の通し番号（フレーム）。None なら、次に書く先頭から
    pub at: Option<u64>,
    /// 1 より大きいと、速く高く鳴る
    pub speed: f64,
    /// 音の途中から始める（秒）
    pub offset_sec: f64,
    /// 叩いて鳴らした音の、叩いた時刻
    pub pressed_sec: Option<f64>,
}

struct Voice {
    play: Play,
    /// 鳴り始めるまでの残り（フレーム）
    wait: u64,
    /// 次に読む所（音のフレーム）と、1フレームで進む量
    next: f64,
    step: f64,
    stop_at: Option<u64>,
    /// 途中で止めるときの、残りの下げ幅
    fade: Option<usize>,
}

/// 急に止めるとプツッと鳴るので、この長さで下げる
const FADE_FRAMES: usize = 96;
const MAX_VOICES: usize = 1024;

/// 音を混ぜる。機器にも時刻にも触らないので、そのまま試験できる
pub struct Mixer {
    bank: Vec<Option<Clip>>,
    voices: Vec<Voice>,
    frame: u64,
    rate: u32,
}

impl Mixer {
    pub fn new(rate: u32, first_frame: u64) -> Self {
        Self { bank: Vec::new(), voices: Vec::with_capacity(MAX_VOICES), frame: first_frame, rate }
    }

    pub fn apply(&mut self, command: Command) {
        match command {
            Command::Load { id, clip } => {
                if self.bank.len() <= id {
                    self.bank.resize(id + 1, None);
                }
                self.voices.retain(|v| v.play.clip != id);
                self.bank[id] = Some(clip);
            }
            Command::Unload { id } => {
                self.voices.retain(|v| v.play.clip != id);
                if let Some(slot) = self.bank.get_mut(id) {
                    *slot = None;
                }
            }
            Command::Play(play) => self.play(play),
            Command::Stop { voice, at } => {
                let at = at.unwrap_or(self.frame);
                // まだ鳴り始めていなければ、鳴らさない
                self.voices.retain(|v| v.play.voice != voice || self.frame + v.wait < at || v.wait == 0);
                for v in self.voices.iter_mut().filter(|v| v.play.voice == voice) {
                    v.stop_at = Some(at);
                }
            }
            Command::Gain { bus, gain } => {
                for v in self.voices.iter_mut().filter(|v| v.play.bus == bus) {
                    v.play.gain = gain;
                }
            }
        }
    }

    fn play(&mut self, play: Play) {
        let Some(Some(clip)) = self.bank.get(play.clip) else { return };
        let step = play.speed * clip.rate as f64 / self.rate as f64;
        let at = play.at.unwrap_or(self.frame);
        // 間に合わなかった分は、その分だけ先から鳴らして、ほかの音とそろえる
        let next = play.offset_sec * clip.rate as f64 + self.frame.saturating_sub(at) as f64 * step;
        if next as usize >= clip.samples.len() / 2 || self.voices.len() >= MAX_VOICES {
            return;
        }
        self.voices.push(Voice { play, wait: at.saturating_sub(self.frame), next, step, stop_at: None, fade: None });
        if at <= self.frame {
            self.cut(self.voices.len() - 1);
        }
    }

    /// 同じ音は1つしか鳴らない（BMS の決まり）。叩いて鳴らした音がからむときだけ、ここで止める
    fn cut(&mut self, started: usize) {
        let Play { clip, pressed_sec, .. } = self.voices[started].play;
        for (i, v) in self.voices.iter_mut().enumerate() {
            let same = i != started && v.play.clip == clip && v.wait == 0 && v.fade.is_none();
            if same && (pressed_sec.is_some() || v.play.pressed_sec.is_some()) {
                v.fade = Some(FADE_FRAMES);
            }
        }
    }

    pub fn render(&mut self, out: &mut [f32]) {
        out.fill(0.0);
        let frames = out.len() / 2;
        for i in 0..self.voices.len() {
            if (1..=frames as u64).contains(&self.voices[i].wait) {
                self.cut(i);
            }
        }
        for v in &mut self.voices {
            let Some(Some(clip)) = self.bank.get(v.play.clip) else { continue };
            let source = clip.samples.as_chunks::<2>().0;
            let skip = v.wait.min(frames as u64) as usize;
            v.wait -= skip as u64;
            let whole = v.step == 1.0 && v.next.fract() == 0.0;
            for (i, frame) in out.as_chunks_mut::<2>().0.iter_mut().enumerate().skip(skip) {
                let at = v.next as usize;
                let Some(&[l, r]) = source.get(at) else { break };
                if v.fade.is_none() && v.stop_at.is_some_and(|s| self.frame + i as u64 >= s) {
                    v.fade = Some(FADE_FRAMES);
                }
                let mut gain = v.play.gain;
                if let Some(left) = &mut v.fade {
                    if *left == 0 {
                        break;
                    }
                    *left -= 1;
                    gain *= *left as f32 / FADE_FRAMES as f32;
                }
                if whole {
                    frame[0] += l * gain;
                    frame[1] += r * gain;
                } else {
                    let [l2, r2] = source.get(at + 1).copied().unwrap_or_default();
                    let part = v.next.fract() as f32;
                    frame[0] += (l + (l2 - l) * part) * gain;
                    frame[1] += (r + (r2 - r) * part) * gain;
                }
                v.next += v.step;
            }
        }
        let bank = &self.bank;
        self.voices.retain(|v| v.fade != Some(0) && bank[v.play.clip].as_ref().is_some_and(|c| (v.next as usize) < c.samples.len() / 2));
        self.frame += frames as u64;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 1000;
    fn clip(value: f32, frames: usize) -> Clip {
        Clip { samples: vec![value; frames * 2].into(), rate: RATE }
    }
    fn mixer_with(id: usize, frames: usize) -> Mixer {
        let mut m = Mixer::new(RATE, 0);
        m.apply(Command::Load { id, clip: clip(0.5, frames) });
        m
    }
    fn sound(clip: usize, at: Option<u64>) -> Play {
        Play { voice: 1, clip, bus: 0, gain: 1.0, at, speed: 1.0, offset_sec: 0.0, pressed_sec: None }
    }
    fn press(clip: usize) -> Command {
        Command::Play(Play { pressed_sec: Some(0.0), ..sound(clip, None) })
    }
    fn left(m: &mut Mixer, frames: usize) -> Vec<f32> {
        let mut out = vec![9.0; frames * 2];
        m.render(&mut out);
        out.as_chunks::<2>().0.iter().map(|f| f[0]).collect()
    }

    #[test]
    fn a_press_sounds_from_the_very_next_frame() {
        let mut m = mixer_with(3, 4);
        left(&mut m, 10);
        m.apply(press(3));
        assert_eq!(left(&mut m, 6), [0.5, 0.5, 0.5, 0.5, 0.0, 0.0]);
    }

    #[test]
    fn a_scheduled_sound_starts_on_its_frame_even_across_buffers() {
        let mut m = mixer_with(0, 3);
        m.apply(Command::Play(sound(0, Some(5))));
        assert_eq!(left(&mut m, 4), [0.0; 4]);
        assert_eq!(left(&mut m, 5), [0.0, 0.5, 0.5, 0.5, 0.0]);
    }

    #[test]
    fn a_late_sound_skips_what_it_missed() {
        let mut m = mixer_with(0, 6);
        left(&mut m, 4);
        m.apply(Command::Play(sound(0, Some(1))));
        assert_eq!(left(&mut m, 4), [0.5, 0.5, 0.5, 0.0]);
        // 終わった音は残らない
        assert!(m.voices.is_empty());
    }

    #[test]
    fn pressing_again_fades_out_the_sound_that_is_still_ringing() {
        let mut m = mixer_with(0, 1000);
        m.apply(press(0));
        left(&mut m, 10);
        m.apply(press(0));
        let out = left(&mut m, 200);
        assert!(out[0] > 0.9 && out[0] < 1.0);
        assert_eq!(out[150], 0.5);
        assert_eq!(m.voices.len(), 1);
    }

    #[test]
    fn a_scheduled_sound_cuts_the_pressed_one_but_guide_clicks_may_overlap() {
        let mut m = mixer_with(0, 1000);
        m.apply(press(0));
        m.apply(Command::Play(sound(0, Some(5))));
        left(&mut m, 200);
        assert_eq!(m.voices.len(), 1);
        m.apply(Command::Play(sound(0, None)));
        assert_eq!(left(&mut m, 1), [1.0]);
    }

    #[test]
    fn stop_works_now_later_and_before_the_start() {
        let mut m = mixer_with(0, 1000);
        m.apply(Command::Play(sound(0, Some(50))));
        m.apply(Command::Stop { voice: 1, at: Some(20) });
        assert!(m.voices.is_empty());
        m.apply(Command::Play(sound(0, None)));
        m.apply(Command::Stop { voice: 1, at: Some(100) });
        assert_eq!(left(&mut m, 100), [0.5; 100]);
        assert_eq!(left(&mut m, 200)[100], 0.0);
        assert!(m.voices.is_empty());
        m.apply(Command::Play(sound(0, None)));
        m.apply(Command::Stop { voice: 1, at: None });
        assert_eq!(left(&mut m, 200)[100], 0.0);
    }

    #[test]
    fn speed_offset_and_other_rates_read_the_right_place() {
        let mut m = Mixer::new(RATE, 0);
        let ramp: Vec<f32> = (0..20).flat_map(|i| [i as f32; 2]).collect();
        m.apply(Command::Load { id: 0, clip: Clip { samples: ramp.clone().into(), rate: RATE } });
        m.apply(Command::Load { id: 1, clip: Clip { samples: ramp.into(), rate: RATE / 2 } });
        m.apply(Command::Play(Play { speed: 1.5, offset_sec: 0.004, ..sound(0, None) }));
        assert_eq!(left(&mut m, 4), [4.0, 5.5, 7.0, 8.5]);
        m.voices.clear();
        m.apply(Command::Play(sound(1, None)));
        assert_eq!(left(&mut m, 4), [0.0, 0.5, 1.0, 1.5]);
    }

    #[test]
    fn a_bus_changes_only_its_own_sounds() {
        let mut m = mixer_with(0, 10);
        m.apply(Command::Load { id: 1, clip: clip(0.25, 10) });
        m.apply(Command::Play(sound(7, None)));
        m.apply(Command::Play(sound(0, None)));
        m.apply(Command::Play(Play { bus: 4, ..sound(1, None) }));
        assert_eq!(left(&mut m, 1), [0.75]);
        m.apply(Command::Gain { bus: 4, gain: 0.0 });
        assert_eq!(left(&mut m, 1), [0.5]);
        m.apply(Command::Unload { id: 0 });
        assert_eq!(left(&mut m, 1), [0.0]);
    }
}
