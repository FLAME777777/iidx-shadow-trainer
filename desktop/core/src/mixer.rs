use std::sync::Arc;

/// 左右の順に並んだ、出力と同じ周波数の音
pub type Sample = Arc<[f32]>;

pub enum Command {
    Load {
        id: usize,
        sample: Sample,
    },
    /// `at` は出力の通し番号（フレーム）。None なら、次に書く先頭から
    Play {
        id: usize,
        gain: f32,
        at: Option<u64>,
        pressed_sec: Option<f64>,
    },
    StopAll,
}

struct Voice {
    id: usize,
    gain: f32,
    /// 鳴り始めるまでの残り（フレーム）
    wait: u64,
    next: usize,
    /// 途中で止めるときの、残りの下げ幅
    fade: Option<usize>,
}

/// 急に止めるとプツッと鳴るので、この長さで下げる
const FADE_FRAMES: usize = 96;
const MAX_VOICES: usize = 256;

/// 音を混ぜる。機器にも時刻にも触らないので、そのまま試験できる
pub struct Mixer {
    bank: Vec<Option<Sample>>,
    voices: Vec<Voice>,
    frame: u64,
}

impl Default for Mixer {
    fn default() -> Self {
        Self { bank: Vec::new(), voices: Vec::with_capacity(MAX_VOICES), frame: 0 }
    }
}

impl Mixer {
    /// これから書く先頭の通し番号
    pub fn frame(&self) -> u64 {
        self.frame
    }

    pub fn apply(&mut self, command: Command) {
        match command {
            Command::Load { id, sample } => {
                if self.bank.len() <= id {
                    self.bank.resize(id + 1, None);
                }
                self.voices.retain(|v| v.id != id);
                self.bank[id] = Some(sample);
            }
            Command::Play { id, gain, at, .. } => self.play(id, gain, at),
            Command::StopAll => self.voices.clear(),
        }
    }

    fn play(&mut self, id: usize, gain: f32, at: Option<u64>) {
        let Some(Some(sample)) = self.bank.get(id) else { return };
        let at = at.unwrap_or(self.frame);
        // 間に合わなかった分は、その分だけ先から鳴らして、ほかの音とそろえる
        let late = self.frame.saturating_sub(at) as usize * 2;
        if late >= sample.len() || self.voices.len() >= MAX_VOICES {
            return;
        }
        // 叩いた音は、同じ音がまだ鳴っていれば止めてから頭から鳴らす（BMS の決まり）
        if at <= self.frame {
            for v in self.voices.iter_mut().filter(|v| v.id == id && v.wait == 0 && v.fade.is_none()) {
                v.fade = Some(FADE_FRAMES);
            }
        }
        self.voices.push(Voice { id, gain, wait: at.saturating_sub(self.frame), next: late, fade: None });
    }

    pub fn render(&mut self, out: &mut [f32]) {
        out.fill(0.0);
        let frames = out.len() / 2;
        for v in &mut self.voices {
            let Some(Some(sample)) = self.bank.get(v.id) else { continue };
            let skip = v.wait.min(frames as u64) as usize;
            v.wait -= skip as u64;
            for frame in out[skip * 2..].as_chunks_mut::<2>().0 {
                let Some(source) = sample.get(v.next..v.next + 2) else { break };
                let mut gain = v.gain;
                if let Some(left) = &mut v.fade {
                    if *left == 0 {
                        break;
                    }
                    *left -= 1;
                    gain *= *left as f32 / FADE_FRAMES as f32;
                }
                frame[0] += source[0] * gain;
                frame[1] += source[1] * gain;
                v.next += 2;
            }
        }
        let bank = &self.bank;
        self.voices.retain(|v| v.fade != Some(0) && bank[v.id].as_ref().is_some_and(|s| v.next + 1 < s.len()));
        self.frame += frames as u64;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mixer_with(id: usize, frames: usize) -> Mixer {
        let mut m = Mixer::default();
        m.apply(Command::Load { id, sample: vec![0.5; frames * 2].into() });
        m
    }
    fn play(id: usize, at: Option<u64>) -> Command {
        Command::Play { id, gain: 1.0, at, pressed_sec: None }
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
        m.apply(play(3, None));
        assert_eq!(left(&mut m, 6), [0.5, 0.5, 0.5, 0.5, 0.0, 0.0]);
    }

    #[test]
    fn a_scheduled_sound_starts_on_its_frame_even_across_buffers() {
        let mut m = mixer_with(0, 3);
        m.apply(play(0, Some(5)));
        assert_eq!(left(&mut m, 4), [0.0; 4]);
        assert_eq!(left(&mut m, 5), [0.0, 0.5, 0.5, 0.5, 0.0]);
    }

    #[test]
    fn a_late_sound_skips_what_it_missed() {
        let mut m = mixer_with(0, 6);
        left(&mut m, 4);
        m.apply(play(0, Some(1)));
        assert_eq!(left(&mut m, 4), [0.5, 0.5, 0.5, 0.0]);
        // 終わった音は残らない
        assert!(m.voices.is_empty());
    }

    #[test]
    fn pressing_again_fades_out_the_sound_that_is_still_ringing() {
        let mut m = mixer_with(0, 1000);
        m.apply(play(0, None));
        left(&mut m, 10);
        m.apply(play(0, None));
        let out = left(&mut m, 200);
        assert!(out[0] > 0.9 && out[0] < 1.0);
        assert_eq!(out[150], 0.5);
        assert_eq!(m.voices.len(), 1);
    }

    #[test]
    fn unknown_sounds_are_ignored_and_overlapping_ones_add_up() {
        let mut m = mixer_with(0, 2);
        m.apply(Command::Load { id: 1, sample: vec![0.25; 4].into() });
        m.apply(play(7, None));
        m.apply(play(0, None));
        m.apply(play(1, None));
        assert_eq!(left(&mut m, 3), [0.75, 0.75, 0.0]);
    }
}
