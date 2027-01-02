use std::collections::HashMap;
use std::ffi::c_void;
use std::mem::size_of;
use std::sync::mpsc;
use std::thread::JoinHandle;

use windows::Win32::Devices::HumanInterfaceDevice::{
    HIDP_BUTTON_CAPS, HIDP_CAPS, HIDP_STATUS_SUCCESS, HIDP_VALUE_CAPS, HidD_GetProductString, HidP_GetButtonCaps, HidP_GetCaps, HidP_GetUsageValue,
    HidP_GetUsages, HidP_GetValueCaps, HidP_Input, PHIDP_PREPARSED_DATA,
};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_TIME_CRITICAL};
use windows::Win32::UI::Input::{
    GetRawInputData, GetRawInputDeviceInfoW, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE, RAWINPUTHEADER, RID_DEVICE_INFO, RID_INPUT, RIDEV_DEVNOTIFY,
    RIDEV_INPUTSINK, RIDI_DEVICEINFO, RIDI_DEVICENAME, RIDI_PREPARSEDDATA, RIM_TYPEHID, RIM_TYPEKEYBOARD, RegisterRawInputDevices,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GIDC_ARRIVAL, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, HWND_MESSAGE,
    IsIconic, MSG, PostThreadMessageW, RI_KEY_BREAK, RI_KEY_E0, RegisterClassW, WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WM_INPUT,
    WM_INPUT_DEVICE_CHANGE, WM_QUIT, WNDCLASSW,
};
use windows::core::{PCWSTR, w};

use crate::clock::now_sec;

/// `pad` は、つないでいる間だけ変わらない機器の番号
#[derive(Clone, Debug, PartialEq)]
pub enum Change {
    /// 鍵の位置の番号。拡張キーは 0x100 を足す。左右の Shift や Ctrl も区別できる
    Key {
        scan: u16,
        down: bool,
    },
    /// ブラウザの番号と同じく、0 から
    Button {
        pad: u32,
        button: u16,
        down: bool,
    },
    /// 0 が X 軸、1 が Y 軸。-1〜1 の位置
    Axis {
        pad: u32,
        axis: u8,
        value: f32,
    },
    PadOn {
        pad: u32,
        name: String,
        buttons: u16,
        axes: u8,
    },
    PadOff {
        pad: u32,
    },
}

#[derive(Clone, Debug)]
pub struct InputEvent {
    pub change: Change,
    pub at_sec: f64,
}

/// 皿がこれより大きく動いたら伝える。小さい揺れは、たまるまで伝えない
const AXIS_STEP: f32 = 0.004;

/// 端から端へ回り込むのを考えた、皿の動いた量
pub fn turned(from: f32, to: f32) -> f32 {
    let delta = to - from;
    if delta.abs() > 1.0 { delta - 2.0 * delta.signum() } else { delta }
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

/// 前面にあって、見えているか。ほかのプログラムが最小化した窓は、見えなくなっても「いちばん前」のままのことがある
pub fn is_seen_in_front() -> bool {
    is_in_front() && !unsafe { IsIconic(GetForegroundWindow()) }.as_bool()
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

/// 抜き差しの知らせは窓に直に届くので、ほかの入力と同じ列に並べ直す
const DEVICE_CHANGED: u32 = WM_APP + 1;

unsafe extern "system" fn window_proc(hwnd: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    unsafe {
        if message == WM_INPUT_DEVICE_CHANGE {
            let _ = PostThreadMessageW(GetCurrentThreadId(), DEVICE_CHANGED, w, l);
        }
        DefWindowProcW(hwnd, message, w, l)
    }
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
            dwFlags: RIDEV_INPUTSINK | RIDEV_DEVNOTIFY,
            hwndTarget: window,
        });
        RegisterRawInputDevices(&devices, size_of::<RAWINPUTDEVICE>() as u32)
    }
}

struct Axis {
    number: u8,
    min: i32,
    max: i32,
    bits: u16,
    last: f32,
}

/// 1台のコントローラーの、読み方と今の状態
struct Pad {
    /// HidP が読む表。u64 で持って、並びの境界をそろえる
    preparsed: Vec<u64>,
    axes: Vec<Axis>,
    buttons: u128,
    id: u32,
    name: String,
    button_count: u16,
}

/// ブラウザと同じ書き方の、機器の名前
fn device_name(device: HANDLE) -> Option<String> {
    let mut info = RID_DEVICE_INFO { cbSize: size_of::<RID_DEVICE_INFO>() as u32, ..Default::default() };
    let mut size = info.cbSize;
    unsafe { GetRawInputDeviceInfoW(Some(device), RIDI_DEVICEINFO, Some((&raw mut info).cast()), &mut size) };
    if info.dwType != RIM_TYPEHID {
        return None;
    }
    let hid = unsafe { info.Anonymous.hid };
    // つないだ知らせは、窓の部品が登録した種類の分まで届く
    if hid.usUsagePage != PAGE_DESKTOP || ![USAGE_JOYSTICK, USAGE_GAMEPAD].contains(&hid.usUsage) {
        return None;
    }
    let mut path = [0u16; 512];
    let mut length = path.len() as u32;
    unsafe { GetRawInputDeviceInfoW(Some(device), RIDI_DEVICENAME, Some(path.as_mut_ptr().cast()), &mut length) };
    let share = FILE_SHARE_READ | FILE_SHARE_WRITE;
    let file = unsafe { CreateFileW(PCWSTR(path.as_ptr()), 0, share, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None) };
    let mut product = [0u16; 127];
    if let Ok(file) = file {
        let _ = unsafe { HidD_GetProductString(file, product.as_mut_ptr().cast(), size_of_val(&product) as u32) };
        let _ = unsafe { CloseHandle(file) };
    }
    let end = product.iter().position(|c| *c == 0).unwrap_or(product.len());
    let text = String::from_utf16_lossy(&product[..end]);
    Some(format!("{} (Vendor: {:04x} Product: {:04x})", text.trim(), hid.dwVendorId, hid.dwProductId))
}

impl Pad {
    fn data(&self) -> PHIDP_PREPARSED_DATA {
        PHIDP_PREPARSED_DATA(self.preparsed.as_ptr() as isize)
    }

    fn open(device: HANDLE, id: u32) -> Option<Self> {
        let name = device_name(device)?;
        let mut size = 0;
        unsafe { GetRawInputDeviceInfoW(Some(device), RIDI_PREPARSEDDATA, None, &mut size) };
        if size == 0 {
            return None;
        }
        let mut pad = Self { preparsed: vec![0; (size as usize).div_ceil(8)], axes: Vec::new(), buttons: 0, id, name, button_count: 0 };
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
                for axis in 0..8u8 {
                    if (first..=last).contains(&(USAGE_X + axis as u16)) {
                        pad.axes.push(Axis { number: axis, min: v.LogicalMin, max: v.LogicalMax, bits: v.BitSize, last: f32::NAN });
                    }
                }
            }
        }
        // 同じ軸が、読み方の違う2つの欄に出てくる機器がある
        pad.axes.sort_by_key(|a| a.number);
        pad.axes.dedup_by_key(|a| a.number);
        let mut count = caps.NumberInputButtonCaps;
        let mut all = vec![HIDP_BUTTON_CAPS::default(); count as usize];
        if count > 0 && unsafe { HidP_GetButtonCaps(HidP_Input, all.as_mut_ptr(), &mut count, pad.data()) } == HIDP_STATUS_SUCCESS {
            let last = |b: &HIDP_BUTTON_CAPS| unsafe { if b.IsRange { b.Anonymous.Range.UsageMax } else { b.Anonymous.NotRange.Usage } };
            pad.button_count = all.iter().take(count as usize).filter(|b| b.UsagePage == PAGE_BUTTON).map(last).max().unwrap_or(0).min(128);
        }
        Some(pad)
    }

    fn on(&self) -> Change {
        let axes = self.axes.last().map_or(0, |a| a.number + 1);
        Change::PadOn { pad: self.id, name: self.name.clone(), buttons: self.button_count, axes }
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
                on_event(InputEvent { change: Change::Button { pad: self.id, button: button as u16, down: now >> button & 1 == 1 }, at_sec });
            }
        }
        for axis in &mut self.axes {
            let mut raw = 0;
            if unsafe { HidP_GetUsageValue(HidP_Input, PAGE_DESKTOP, None, USAGE_X + axis.number as u16, &mut raw, data, report) } != HIDP_STATUS_SUCCESS {
                continue;
            }
            let value = to_unit(signed(raw, axis.bits, axis.min), axis.min, axis.max);
            if axis.last.is_nan() || turned(axis.last, value).abs() > AXIS_STEP {
                axis.last = value;
                on_event(InputEvent { change: Change::Axis { pad: self.id, axis: axis.number, value }, at_sec });
            }
        }
    }
}

/// 負の値も届ける軸は、符号を広げる。Windows は、届いたビットを正の数のまま返す
fn signed(raw: u32, bits: u16, min: i32) -> i32 {
    if min >= 0 || !(1..32).contains(&bits) {
        return raw as i32;
    }
    let shift = 32 - bits as u32;
    ((raw << shift) as i32) >> shift
}

/// 機器の値を、ブラウザと同じ -1〜1 にする
fn to_unit(raw: i32, min: i32, max: i32) -> f32 {
    // 最大が -1 と届く機器がある（符号なしの最大値を、符号ありで申告している）
    let (min, max) = if max <= min { (0, 0xffff) } else { (min, max) };
    ((raw - min) as f64 / (max - min) as f64 * 2.0 - 1.0).clamp(-1.0, 1.0) as f32
}

fn listen(mut on_event: impl FnMut(InputEvent)) {
    let mut pads: HashMap<isize, Option<Pad>> = HashMap::new();
    let mut last_id = 0;
    let mut open = |device: HANDLE| {
        last_id += 1;
        Pad::open(device, last_id)
    };
    let mut held = [false; 0x200];
    // RAWINPUT の並びの境界に合わせるため、u64 で持つ
    let mut buffer = vec![0u64; 512];
    let mut message = MSG::default();
    while unsafe { GetMessageW(&mut message, None, 0, 0) }.as_bool() {
        let at_sec = now_sec();
        if message.message == DEVICE_CHANGED {
            let device = message.lParam.0;
            // 抜けた機器の番号は、別の機器に使い回されることがある
            if let Some(Some(old)) = pads.remove(&device) {
                on_event(InputEvent { change: Change::PadOff { pad: old.id }, at_sec });
            }
            if message.wParam.0 as u32 == GIDC_ARRIVAL {
                let pad = open(HANDLE(device as *mut c_void));
                if let Some(pad) = &pad {
                    on_event(InputEvent { change: pad.on(), at_sec });
                }
                pads.insert(device, pad);
            }
        } else if message.message == WM_INPUT {
            let mut size = (buffer.len() * 8) as u32;
            let handle = HRAWINPUT(message.lParam.0 as *mut c_void);
            let got = unsafe { GetRawInputData(handle, RID_INPUT, Some(buffer.as_mut_ptr().cast()), &mut size, size_of::<RAWINPUTHEADER>() as u32) };
            if got != u32::MAX && got > 0 {
                let raw = unsafe { &*buffer.as_ptr().cast::<RAWINPUT>() };
                if raw.header.dwType == RIM_TYPEKEYBOARD.0 {
                    let key = unsafe { raw.data.keyboard };
                    let down = key.Flags as u32 & RI_KEY_BREAK == 0;
                    let extended = key.Flags as u32 & RI_KEY_E0 != 0;
                    let scan = key.MakeCode & 0xff | if extended { 0x100 } else { 0 };
                    // 0x12a は、矢印などの前に機器が付け足す見せかけの Shift。押し続けている間の繰り返しも捨てる
                    if scan != 0 && scan != 0xff && scan != 0x12a && held[scan as usize] != down {
                        held[scan as usize] = down;
                        on_event(InputEvent { change: Change::Key { scan, down }, at_sec });
                    }
                } else if raw.header.dwType == RIM_TYPEHID.0 {
                    let pad = pads.entry(raw.header.hDevice.0 as isize).or_insert_with(|| {
                        let pad = open(raw.header.hDevice);
                        if let Some(pad) = &pad {
                            on_event(InputEvent { change: pad.on(), at_sec });
                        }
                        pad
                    });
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
    use super::{signed, to_unit, turned};

    #[test]
    fn turning_past_the_end_counts_the_short_way() {
        assert!((turned(0.99, -0.97) - 0.04).abs() < 1e-6);
        assert!((turned(-0.97, 0.99) + 0.04).abs() < 1e-6);
        assert!((turned(0.1, 0.2) - 0.1).abs() < 1e-6);
    }

    /// -127〜127 と申告する皿を一周させて、どこで回しても同じだけ動いたと分かるか
    #[test]
    fn a_signed_turntable_reports_every_step_of_the_circle() {
        let at = |raw: u32| to_unit(signed(raw & 0xff, 8, -127), -127, 127);
        let steps: Vec<f32> = (0..256).map(|raw| turned(at(raw), at(raw + 1))).collect();
        assert_eq!(steps.iter().filter(|s| (**s - 2.0 / 254.0).abs() < 1e-5).count(), 254);
        assert!(steps.iter().all(|s| (0.0..0.008).contains(s)));
        assert_eq!(signed(0xff, 8, 0), 255);
        assert_eq!(signed(0xffff, 16, -32768), -1);
    }

    #[test]
    fn axis_values_match_what_the_browser_reports() {
        assert_eq!(to_unit(0, 0, 255), -1.0);
        assert_eq!(to_unit(255, 0, 255), 1.0);
        assert!(to_unit(128, 0, 255).abs() < 0.01);
        assert_eq!(to_unit(-127, -127, 127), -1.0);
        assert_eq!(to_unit(0xffff, 0, -1), 1.0);
    }
}
