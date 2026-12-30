use serde::Deserialize;
use shadow_core::input::{Change, turned};

/// どの入力が、どのレーンか。皿は 0
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lanes {
    /// 鍵の位置の番号とレーン
    pub keys: Vec<(u16, u8)>,
    /// ボタンの番号とレーン
    pub buttons: Vec<(u16, u8)>,
    pub axis: Option<u8>,
    /// 押している間は設定の操作になり、鍵盤が鳴らないボタン（E1・E2・E4）
    pub mute_buttons: Vec<u16>,
    /// 同じく、鍵盤の鍵（Enter）。皿は鳴る
    pub mute_key: Option<u16>,
}

/// レーンごとの、音のあるノーツ
#[derive(Clone, Default, Deserialize)]
pub struct Plan {
    pub bus: u32,
    pub gain: f32,
    /// 譜面の時刻（ms）と音の番号。時刻の順
    pub lanes: [Vec<(f64, usize)>; 8],
}

/// 出力の時刻と、譜面の時刻の対応
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanClock {
    /// 譜面の 0 が聞こえる時刻（秒）
    pub zero_sec: f64,
    /// これより前は、まだ始まっていない
    pub from_sec: f64,
    pub speed: f64,
    /// 判定のずれの補正
    pub press_offset_ms: f64,
}

/// これだけ動かなければ、皿を離したとみなす。画面側の判定と同じ
const SCRATCH_REST_SEC: f64 = 0.095;
/// 切り返しと認める、いちばん短い間隔
const SCRATCH_REVERSE_SEC: f64 = 0.032;

/// 叩いたら、画面を通さずに鳴らす
#[derive(Default)]
pub struct KeySounds {
    pub lanes: Lanes,
    pub plan: Option<Plan>,
    pub clock: Option<PlanClock>,
}

/// 入力の移り変わりから、叩いたレーンを見つける
#[derive(Default)]
pub struct Presses {
    held: Vec<u16>,
    key_held: bool,
    at: Option<f32>,
    sign: f32,
    moved_sec: f64,
    pressed_sec: f64,
}

impl Presses {
    pub fn press(&mut self, lanes: &Lanes, change: &Change, at_sec: f64) -> Option<u8> {
        let find = |table: &[(u16, u8)], n: u16| table.iter().find(|(k, _)| *k == n).map(|(_, lane)| *lane);
        // 鳴らせる間に皿が止まれば、向きを忘れる
        if !self.muted(lanes) && at_sec - self.moved_sec >= SCRATCH_REST_SEC {
            self.sign = 0.0;
        }
        match *change {
            Change::Key { scan, down } => {
                if Some(scan) == lanes.mute_key {
                    self.key_held = down;
                }
                find(&lanes.keys, scan).filter(|lane| down && (*lane == 0 || !self.key_held))
            }
            Change::Button { button, down, .. } => {
                self.held.retain(|b| *b != button);
                if down {
                    self.held.push(button);
                }
                find(&lanes.buttons, button).filter(|_| down && !self.muted(lanes))
            }
            Change::Axis { axis, value, .. } if Some(axis) == lanes.axis => {
                let sign = turned(self.at.replace(value)?, value).signum();
                let rested = at_sec - self.moved_sec >= SCRATCH_REST_SEC;
                let reversed = self.sign != 0.0 && sign != self.sign && at_sec - self.pressed_sec >= SCRATCH_REVERSE_SEC;
                self.moved_sec = at_sec;
                if self.muted(lanes) {
                    return None;
                }
                self.sign = sign;
                if !(rested || reversed) {
                    return None;
                }
                self.pressed_sec = at_sec;
                Some(0)
            }
            _ => None,
        }
    }

    fn muted(&self, lanes: &Lanes) -> bool {
        lanes.mute_buttons.iter().any(|b| self.held.contains(b))
    }
}

impl KeySounds {
    /// 空打ちでも鳴るように、そのレーンでいちばん近いノーツの音を使う。`heard_sec` は叩いたときに聞こえていた所
    pub fn sound(&self, lane: u8, heard_sec: f64) -> Option<(&Plan, usize, f64)> {
        let (plan, clock) = (self.plan.as_ref()?, self.clock?);
        if heard_sec < clock.from_sec {
            return None;
        }
        let at = (heard_sec - clock.zero_sec) * 1000.0 * clock.speed - clock.press_offset_ms;
        let notes = plan.lanes.get(lane as usize)?;
        let next = notes.partition_point(|n| n.0 < at);
        let (before, after) = (next.checked_sub(1).and_then(|i| notes.get(i)), notes.get(next));
        let near = match (before, after) {
            // 同じ近さなら前のノーツ
            (Some(b), Some(a)) => Some(if at - b.0 <= a.0 - at { b } else { a }),
            (b, a) => b.or(a),
        };
        near.map(|n| (plan, n.1, clock.speed))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lanes() -> Lanes {
        Lanes { keys: vec![(0x2c, 1), (0x2a, 0)], buttons: vec![(0, 1), (1, 2)], axis: Some(0), mute_buttons: vec![8, 9], mute_key: Some(0x1c) }
    }
    fn button(button: u16, down: bool) -> Change {
        Change::Button { pad: 1, button, down }
    }

    #[test]
    fn settings_buttons_silence_the_keys() {
        let mut p = Presses::default();
        assert_eq!(p.press(&lanes(), &button(1, true), 0.0), Some(2));
        assert_eq!(p.press(&lanes(), &button(1, false), 0.0), None);
        p.press(&lanes(), &button(8, true), 0.0);
        assert_eq!(p.press(&lanes(), &button(1, true), 0.0), None);
        p.press(&lanes(), &button(8, false), 0.0);
        assert_eq!(p.press(&lanes(), &button(0, true), 0.0), Some(1));
        p.press(&lanes(), &Change::Key { scan: 0x1c, down: true }, 0.0);
        assert_eq!(p.press(&lanes(), &Change::Key { scan: 0x2c, down: true }, 0.0), None);
        assert_eq!(p.press(&lanes(), &Change::Key { scan: 0x2a, down: true }, 0.0), Some(0));
    }

    #[test]
    fn a_turn_is_one_press_until_it_reverses_or_rests() {
        let mut p = Presses::default();
        let turns = [(0.0, 1.0), (0.02, 1.01), (0.04, 1.02), (0.02, 1.05), (0.03, 1.06), (0.0, 1.09), (-0.02, 1.3)];
        let got = turns.map(|(value, at)| p.press(&lanes(), &Change::Axis { pad: 1, axis: 0, value }, at).is_some());
        assert_eq!(got, [false, true, false, true, false, true, true]);
    }

    /// 画面側（gamepad.ts・keyboard.ts・bmsMixer.ts）と同じ答えになるか。中身は sameAsPage.test.ts が作る
    #[test]
    fn the_page_and_this_side_agree() {
        #[derive(Deserialize)]
        struct Case {
            lanes: Lanes,
            plan: Plan,
            clock: PlanClock,
            /// 時刻（秒）、種類（key・button・axis）、番号、値、鳴るはずの音
            steps: Vec<(f64, String, u16, f32, Option<usize>)>,
        }
        let cases: Vec<Case> = serde_json::from_str(include_str!("../tests/same_as_page.json")).unwrap();
        assert!(cases.len() >= 20);
        for (n, case) in cases.into_iter().enumerate() {
            let mut presses = Presses::default();
            let sounds = KeySounds { lanes: case.lanes, plan: Some(case.plan), clock: Some(case.clock) };
            for (i, (at, kind, number, value, expected)) in case.steps.into_iter().enumerate() {
                let change = match kind.as_str() {
                    "key" => Change::Key { scan: number, down: value > 0.0 },
                    "button" => Change::Button { pad: 1, button: number, down: value > 0.0 },
                    _ => Change::Axis { pad: 1, axis: number as u8, value },
                };
                let got = presses.press(&sounds.lanes, &change, at).and_then(|lane| sounds.sound(lane, at)).map(|s| s.1);
                assert_eq!(got, expected, "{n}組目の{i}番目 {at} {change:?}");
            }
        }
    }

    #[test]
    fn the_nearest_note_in_the_lane_sounds() {
        let mut plan = Plan::default();
        plan.lanes[1] = vec![(1000.0, 7), (2000.0, 8)];
        let mut k = KeySounds {
            plan: Some(plan),
            clock: Some(PlanClock { zero_sec: 10.0, from_sec: 10.1, speed: 2.0, press_offset_ms: 0.0 }),
            ..Default::default()
        };
        let at = |k: &KeySounds, sec| k.sound(1, sec).map(|(_, id, _)| id);
        assert_eq!([at(&k, 10.0), at(&k, 10.2), at(&k, 10.75), at(&k, 10.76), at(&k, 20.0)], [None, Some(7), Some(7), Some(8), Some(8)]);
        assert!(k.sound(2, 11.0).is_none());
        k.clock = None;
        assert_eq!(at(&k, 11.0), None);
    }
}
