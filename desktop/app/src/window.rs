//! 窓の形と場所を覚える
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use shadow_core::files::write_whole;
use tauri::{Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};

use crate::{Done, text};

/// 画面の画素で数えた、枠の中の大きさと、枠の左上
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Place {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
    fullscreen: bool,
}

pub struct Keeper(PathBuf);

/// 窓の上の端がつかめるだけ見えていれば、その画面に出せる
const VISIBLE_PX: i64 = 100;

fn is_on(place: &Place, at: PhysicalPosition<i32>, size: PhysicalSize<u32>) -> bool {
    let (left, top) = (at.x as i64, at.y as i64);
    let (right, bottom) = (left + size.width as i64, top + size.height as i64);
    let (x, y) = (place.x as i64, place.y as i64);
    let across = right.min(x + place.width as i64) - left.max(x);
    across >= VISIBLE_PX && y >= top - 20 && y + VISIBLE_PX <= bottom
}

impl Keeper {
    pub fn new(data: &Path) -> Self {
        Self(data.join("window.json"))
    }

    fn load(&self) -> Option<Place> {
        serde_json::from_slice(&fs::read(&self.0).ok()?).ok()
    }

    /// 前と同じ形で出す。初めてなら全画面。前の画面がなければ、主な画面の中央に出す
    pub fn restore(&self, window: &WebviewWindow) -> tauri::Result<()> {
        let place = self.load();
        if let Some(place) = place {
            window.set_size(PhysicalSize::new(place.width, place.height))?;
            if window.available_monitors()?.iter().any(|m| is_on(&place, *m.position(), *m.size())) {
                window.set_position(PhysicalPosition::new(place.x, place.y))?;
            } else {
                window.center()?;
            }
            if place.maximized {
                window.maximize()?;
            }
        }
        window.set_fullscreen(place.is_none_or(|p| p.fullscreen))
    }

    /// 全画面や最大化の間は、元に戻したときの大きさと位置を変えない
    pub fn save(&self, window: &WebviewWindow) -> Done {
        let (maximized, fullscreen) = (window.is_maximized().map_err(text)?, window.is_fullscreen().map_err(text)?);
        if window.is_minimized().map_err(text)? {
            return Ok(());
        }
        let mut place = self.load();
        if !(maximized || fullscreen) || place.is_none() {
            let (at, size) = (window.outer_position().map_err(text)?, window.inner_size().map_err(text)?);
            // 初めての全画面のまま閉じたときは、まだ窓の大きさを決めていない
            let (width, height) = if fullscreen { (1280, 720) } else { (size.width, size.height) };
            place = Some(Place { x: at.x, y: at.y, width, height, maximized, fullscreen });
        }
        let place = place.map(|p| Place { maximized, fullscreen, ..p });
        write_whole(&self.0, &serde_json::to_vec(&place).map_err(text)?).map_err(text)
    }
}

#[tauri::command(async)]
pub fn window_fullscreen(window: WebviewWindow, keeper: State<Keeper>) -> Done {
    let on = window.is_fullscreen().map_err(text)?;
    if !on {
        // 戻したときの大きさと位置を、先に覚える
        keeper.save(&window)?;
    }
    window.set_fullscreen(!on).map_err(text)?;
    keeper.save(&window)
}

/// 片付けが済んだ画面から呼ばれる
#[tauri::command]
pub fn window_quit(window: WebviewWindow) -> Done {
    window.app_handle().state::<Keeper>().save(&window)?;
    window.destroy().map_err(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_left_on_a_missing_screen_is_not_there() {
        let place = |x, y| Place { x, y, width: 1280, height: 720, maximized: false, fullscreen: false };
        let main = (PhysicalPosition::new(0, 0), PhysicalSize::new(1920, 1080));
        let on = |p: Place| is_on(&p, main.0, main.1);
        assert!(on(place(300, 200)) && on(place(-8, 0)) && on(place(1800, 900)));
        assert!(!on(place(1920, 0)) && !on(place(-1270, 0)) && !on(place(0, 1060)) && !on(place(0, -720)));
        let left = (PhysicalPosition::new(-2560, -200), PhysicalSize::new(2560, 1440));
        assert!(is_on(&place(-2000, 0), left.0, left.1));
    }
}
