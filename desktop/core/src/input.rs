use std::collections::HashMap;
use std::ffi::c_void;
use std::mem::size_of;
use std::sync::mpsc;
use std::thread::JoinHandle;

use windows::Win32::Devices::HumanInterfaceDevice::{
    HIDP_CAPS, HIDP_STATUS_SUCCESS, HIDP_VALUE_CAPS, HidP_GetCaps, HidP_GetUsageValue, HidP_GetUsages, HidP_GetValueCaps, HidP_Input,
    PHIDP_PREPARSED_DATA,
};
use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_TIME_CRITICAL};
use windows::Win32::UI::Input::{
    GetRawInputData, GetRawInputDeviceInfoW, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_INPUT, RIDEV_INPUTSINK, RIDI_PREPARSEDDATA,
    RIM_TYPEHID, RIM_TYPEKEYBOARD, RegisterRawInputDevices,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, HWND_MESSAGE, MSG,
    PostThreadMessageW, RI_KEY_BREAK, RegisterClassW, WINDOW_EX_STYLE, WINDOW_STYLE, WM_INPUT, WM_QUIT, WNDCLASSW,
};
use windows::core::w;

use crate::clock::now_sec;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Control {
    /// Windows の仮想キー番号
    Key(u16),
    /// コントローラーのボタン。ブラウザの番号と同じく、0 から
    Button(u16),
    /// 皿。0（X軸）か 1（Y軸）と、-1〜1 の位置
    Axis(u8, f32),
}

#[derive(Clone, Copy, Debug)]
pub struct InputEvent {
    pub control: Control,
    pub down: bool,
    pub at_sec: f64,
}

/// 入力を待つ専用のスレッド。機器が送ってきた瞬間に呼ぶので、画面の更新を待たない
pub struct Input {
    thread_id: u32,
    thread: Option<JoinHandle<()>>,
}

/// いちばん前の窓が、このアプリのものか
pub fn is_in_front() -> bool {
    let mut owner = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut owner)) };
    owner == std::process::id()
}

impl Input {
    pub fn start(on_event: impl FnMut(InputEvent) + Send + 'static) -> Result<Self, String> {
        let (ready, started) = mpsc::channel();
        let thread = std::thread::Builder::new()
            .name("input".into())
            .spawn(move || match open_window() {
                Ok(()) => {
                    let _ = ready.send(Ok(unsafe { GetCurrentThreadId() }));
                    listen(on_event);
                }
                Err(e) => drop(ready.send(Err(e.to_string()))),
            })
            .map_err(|e| e.to_string())?;
        let thread_id = started.recv().map_err(|e| e.to_string())??;
        Ok(Self { thread_id, thread: Some(thread) })
    }
}

impl Drop for Input {
    fn drop(&mut self) {
        let _ = unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) };
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

unsafe extern "system" fn window_proc(hwnd: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe { DefWindowProcW(hwnd, message, w, l) }
}

const PAGE_DESKTOP: u16 = 1;
const PAGE_BUTTON: u16 = 9;
const USAGE_JOYSTICK: u16 = 4;
const USAGE_GAMEPAD: u16 = 5;
const USAGE_KEYBOARD: u16 = 6;
const USAGE_X: u16 = 0x30;

fn open_window() -> windows::core::Result<()> {
    unsafe {
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
        let instance = GetModuleHandleW(None)?.into();
        let class = WNDCLASSW { lpfnWndProc: Some(window_proc), hInstance: instance, lpszClassName: w!("ShadowInput"), ..Default::default() };
        RegisterClassW(&class);
        let window = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class.lpszClassName,
            None,
            WINDOW_STYLE(0),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            Some(instance),
            None,
        )?;
        // 画面は別のプロセスが描くので、裏にいる扱いでも受け取る。どの窓が前にあるかは、使う側で見る
        let devices = [USAGE_KEYBOARD, USAGE_JOYSTICK, USAGE_GAMEPAD].map(|usage| RAWINPUTDEVICE {
            usUsagePage: PAGE_DESKTOP,
            usUsage: usage,
            dwFlags: RIDEV_INPUTSINK,
            hwndTarget: window,
        });
        RegisterRawInputDevices(&devices, size_of::<RAWINPUTDEVICE>() as u32)
    }
}

/// 1台のコントローラーの、読み方と今の状態
struct Pad {
    /// HidP が読む表。u64 で持って、並びの境界をそろえる
    preparsed: Vec<u64>,
    axes: Vec<(u8, i32, i32, f32)>,
    buttons: u128,
}

impl Pad {
    fn data(&self) -> PHIDP_PREPARSED_DATA {
        PHIDP_PREPARSED_DATA(self.preparsed.as_ptr() as isize)
    }

    fn open(device: HANDLE) -> Option<Self> {
        let mut size = 0;
        unsafe { GetRawInputDeviceInfoW(Some(device), RIDI_PREPARSEDDATA, None, &mut size) };
        if size == 0 {
            return None;
        }
        let mut pad = Self { preparsed: vec![0; (size as usize).div_ceil(8)], axes: Vec::new(), buttons: 0 };
        let got = unsafe { GetRawInputDeviceInfoW(Some(device), RIDI_PREPARSEDDATA, Some(pad.preparsed.as_mut_ptr().cast()), &mut size) };
        if got == u32::MAX {
            return None;
        }
        let mut caps = HIDP_CAPS::default();
        if unsafe { HidP_GetCaps(pad.data(), &mut caps) } != HIDP_STATUS_SUCCESS {
            return None;
        }
        let mut count = caps.NumberInputValueCaps;
        let mut values = vec![HIDP_VALUE_CAPS::default(); count as usize];
        if count > 0 && unsafe { HidP_GetValueCaps(HidP_Input, values.as_mut_ptr(), &mut count, pad.data()) } == HIDP_STATUS_SUCCESS {
            for v in values.iter().take(count as usize).filter(|v| v.UsagePage == PAGE_DESKTOP) {
                let first = unsafe { v.Anonymous.Range.UsageMin };
                let last = if v.IsRange { unsafe { v.Anonymous.Range.UsageMax } } else { first };
                for axis in 0..2u8 {
                    if (first..=last).contains(&(USAGE_X + axis as u16)) {
                        pad.axes.push((axis, v.LogicalMin, v.LogicalMax, f32::NAN));
                    }
                }
            }
        }
        Some(pad)
    }

    fn read(&mut self, report: &mut [u8], at_sec: f64, on_event: &mut impl FnMut(InputEvent)) {
        let data = self.data();
        let mut usages = [0u16; 128];
        let mut count = usages.len() as u32;
        let status = unsafe { HidP_GetUsages(HidP_Input, PAGE_BUTTON, None, usages.as_mut_ptr(), &mut count, data, report) };
        if status == HIDP_STATUS_SUCCESS {
            let now = usages[..count as usize].iter().filter(|u| (1..=128).contains(*u)).fold(0u128, |bits, u| bits | 1 << (u - 1));
            let mut changed = now ^ self.buttons;
            self.buttons = now;
            while changed != 0 {
                let button = changed.trailing_zeros();
                changed &= changed - 1;
                on_event(InputEvent { control: Control::Button(button as u16), down: now >> button & 1 == 1, at_sec });
            }
        }
        for (axis, min, max, last) in &mut self.axes {
            let mut raw = 0;
            if unsafe { HidP_GetUsageValue(HidP_Input, PAGE_DESKTOP, None, USAGE_X + *axis as u16, &mut raw, data, report) } != HIDP_STATUS_SUCCESS {
                continue;
            }
            let value = to_unit(raw as i32, *min, *max);
            if value != *last {
                *last = value;
                on_event(InputEvent { control: Control::Axis(*axis, value), down: true, at_sec });
            }
        }
    }
}

/// 機器の値を、ブラウザと同じ -1〜1 にする
fn to_unit(raw: i32, min: i32, max: i32) -> f32 {
    // 最大が -1 と届く機器がある（符号なしの最大値を、符号ありで申告している）
    let (min, max) = if max <= min { (0, 0xffff) } else { (min, max) };
    ((raw - min) as f64 / (max - min) as f64 * 2.0 - 1.0).clamp(-1.0, 1.0) as f32
}

fn listen(mut on_event: impl FnMut(InputEvent)) {
    let mut pads: HashMap<isize, Option<Pad>> = HashMap::new();
    let mut held = [false; 256];
    // RAWINPUT の並びの境界に合わせるため、u64 で持つ
    let mut buffer = vec![0u64; 512];
    let mut message = MSG::default();
    while unsafe { GetMessageW(&mut message, None, 0, 0) }.as_bool() {
        if message.message == WM_INPUT {
            let at_sec = now_sec();
            let mut size = (buffer.len() * 8) as u32;
            let handle = HRAWINPUT(message.lParam.0 as *mut c_void);
            let got = unsafe { GetRawInputData(handle, RID_INPUT, Some(buffer.as_mut_ptr().cast()), &mut size, size_of::<RAWINPUTHEADER>() as u32) };
            if got != u32::MAX && got > 0 {
                let raw = unsafe { &*buffer.as_ptr().cast::<RAWINPUT>() };
                if raw.header.dwType == RIM_TYPEKEYBOARD.0 {
                    let key = unsafe { raw.data.keyboard };
                    let down = key.Flags as u32 & RI_KEY_BREAK == 0;
                    // 押し続けている間の繰り返しは捨てる
                    if let Some(h) = held.get_mut(key.VKey as usize)
                        && *h != down
                    {
                        *h = down;
                        on_event(InputEvent { control: Control::Key(key.VKey), down, at_sec });
                    }
                } else if raw.header.dwType == RIM_TYPEHID.0 {
                    let pad = pads.entry(raw.header.hDevice.0 as isize).or_insert_with(|| Pad::open(raw.header.hDevice));
                    let (each, count) = unsafe { (raw.data.hid.dwSizeHid as usize, raw.data.hid.dwCount as usize) };
                    let start = unsafe { raw.data.hid.bRawData.as_ptr() as usize } - buffer.as_ptr() as usize;
                    if let Some(pad) = pad
                        && each > 0
                        && start + each * count <= got as usize
                    {
                        let bytes = unsafe { std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast::<u8>().add(start), each * count) };
                        for report in bytes.chunks_exact_mut(each) {
                            pad.read(report, at_sec, &mut on_event);
                        }
                    }
                }
            }
        }
        unsafe { DispatchMessageW(&message) };
    }
}

#[cfg(test)]
mod tests {
    use super::to_unit;

    #[test]
    fn axis_values_match_what_the_browser_reports() {
        assert_eq!(to_unit(0, 0, 255), -1.0);
        assert_eq!(to_unit(255, 0, 255), 1.0);
        assert!(to_unit(128, 0, 255).abs() < 0.01);
        assert_eq!(to_unit(-127, -127, 127), -1.0);
        assert_eq!(to_unit(0xffff, 0, -1), 1.0);
    }
}
