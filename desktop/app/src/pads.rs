use shadow_core::input::Change;

#[derive(Clone, Debug, PartialEq)]
pub struct Pad {
    id: u32,
    pub name: String,
    pub buttons: u16,
    pub axes: u8,
}

/// つないである機器。2台以上あるときは、最初に押した方だけを使う
#[derive(Default)]
pub struct Pads {
    all: Vec<Pad>,
    current: Option<u32>,
    /// 押したことで決まったか。まだなら、先につないだ方を仮に選んでいる
    claimed: bool,
}

impl Pads {
    pub fn current(&self) -> Option<&Pad> {
        self.all.iter().find(|p| Some(p.id) == self.current)
    }

    /// 使う機器が変わったら true
    pub fn note(&mut self, change: &Change) -> bool {
        let before = self.current;
        match change {
            Change::PadOn { pad, name, buttons, axes } => {
                self.all.push(Pad { id: *pad, name: name.clone(), buttons: *buttons, axes: *axes });
                self.current = self.current.or(Some(*pad));
            }
            Change::PadOff { pad } => {
                self.all.retain(|p| p.id != *pad);
                if self.current == Some(*pad) {
                    (self.current, self.claimed) = (self.all.first().map(|p| p.id), false);
                }
            }
            Change::Button { pad, down: true, .. } if !self.claimed => (self.current, self.claimed) = (Some(*pad), true),
            _ => {}
        }
        self.current != before
    }

    /// 使っている機器からの知らせか。鍵盤は、いつも使う
    pub fn uses(&self, change: &Change) -> bool {
        match change {
            Change::Key { .. } => true,
            Change::Button { pad, .. } | Change::Axis { pad, .. } => self.current == Some(*pad),
            Change::PadOn { .. } | Change::PadOff { .. } => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on(pad: u32) -> Change {
        Change::PadOn { pad, name: format!("機器{pad}"), buttons: 12, axes: 2 }
    }
    fn press(pad: u32) -> Change {
        Change::Button { pad, button: 0, down: true }
    }

    #[test]
    fn the_pad_pressed_first_is_used_until_it_is_pulled_out() {
        let mut pads = Pads::default();
        assert!(pads.note(&on(1)));
        assert!(!pads.note(&on(2)));
        assert!(pads.note(&press(2)));
        assert!(!pads.note(&press(1)));
        assert!(pads.uses(&press(2)) && !pads.uses(&press(1)));
        assert!(pads.note(&Change::PadOff { pad: 2 }));
        assert_eq!(pads.current().map(|p| p.name.as_str()), Some("機器1"));
        assert!(pads.note(&Change::PadOff { pad: 1 }));
        assert!(pads.current().is_none());
        // つなぎ直すと、別の番号で戻ってくる
        assert!(pads.note(&on(3)));
    }
}
