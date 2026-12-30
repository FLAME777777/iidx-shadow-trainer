//! Rust で直接描いたら、打鍵から画面が変わるまでがどれだけ縮むかを見るための、いちばん小さい画面。
//! screen <native|free> <秒>   native は画面の更新に合わせる。free は合わせずに毎秒240回描く
use shadow_core::clock::now_sec;
use shadow_core::input::{Change, Input, is_in_front};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::*;
use windows::Win32::Graphics::Dxgi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::WaitForSingleObject;
use windows::Win32::UI::HiDpi::*;
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{Interface, Result, w};

extern "system" fn window_proc(hwnd: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if message == WM_DESTROY {
        unsafe { PostQuitMessage(0) };
        return LRESULT(0);
    }
    unsafe { DefWindowProcW(hwnd, message, w, l) }
}

fn main() -> Result<()> {
    let vsync = std::env::args().nth(1).as_deref() != Some("free");
    let seconds: f64 = std::env::args().nth(2).and_then(|v| v.parse().ok()).unwrap_or(45.0);
    let held = Arc::new(AtomicBool::new(false));
    let seen = held.clone();
    let _input = Input::start(move |e| {
        if let Change::Key { scan: 0x1f, down } = e.change
            && (!down || is_in_front())
        {
            seen.store(down, Ordering::Relaxed);
        }
    })
    .expect("入力を開けない");
    unsafe {
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)?;
        let instance = GetModuleHandleW(None)?.into();
        let class = WNDCLASSW { lpfnWndProc: Some(window_proc), hInstance: instance, lpszClassName: w!("ShadowScreen"), ..Default::default() };
        RegisterClassW(&class);
        let mut size = RECT { left: 0, top: 0, right: 1280, bottom: 720 };
        AdjustWindowRect(&mut size, WS_OVERLAPPEDWINDOW, false)?;
        let hwnd = CreateWindowExW(
            WINDOW_EX_STYLE(0),
            class.lpszClassName,
            w!("Shadow Trainer Native"),
            WS_OVERLAPPEDWINDOW | WS_VISIBLE,
            80,
            80,
            size.right - size.left,
            size.bottom - size.top,
            None,
            None,
            Some(instance),
            None,
        )?;
        let (mut device, mut context) = (None, None);
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
        let device = device.unwrap();
        let context: ID3D11DeviceContext1 = context.unwrap().cast()?;
        let factory: IDXGIFactory2 = CreateDXGIFactory2(DXGI_CREATE_FACTORY_FLAGS(0))?;
        let flags = DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT.0 | DXGI_SWAP_CHAIN_FLAG_ALLOW_TEARING.0;
        let desc = DXGI_SWAP_CHAIN_DESC1 {
            Width: 1280,
            Height: 720,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
            BufferCount: 2,
            SwapEffect: DXGI_SWAP_EFFECT_FLIP_DISCARD,
            Flags: flags as u32,
            ..Default::default()
        };
        let chain: IDXGISwapChain2 = factory.CreateSwapChainForHwnd(&device, hwnd, &desc, None, None)?.cast()?;
        chain.SetMaximumFrameLatency(1)?;
        let ready = chain.GetFrameLatencyWaitableObject();

        let began = now_sec();
        let mut frames = Vec::new();
        let mut message = MSG::default();
        while now_sec() - began < seconds {
            while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() {
                if message.message == WM_QUIT {
                    return Ok(());
                }
                DispatchMessageW(&message);
            }
            WaitForSingleObject(ready, 100);
            if !vsync {
                std::thread::sleep(
                    std::time::Duration::from_micros(4167)
                        .saturating_sub(std::time::Duration::from_secs_f64((now_sec() - frames.last().copied().unwrap_or(0.0)).clamp(0.0, 0.004))),
                );
            }
            let now = now_sec();
            frames.push(now);
            let back: ID3D11Texture2D = chain.GetBuffer(0)?;
            let mut view = None;
            device.CreateRenderTargetView(&back, None, Some(&mut view))?;
            let view = view.unwrap();
            context.ClearRenderTargetView(&view, &[0.03, 0.04, 0.07, 1.0]);
            for i in 0..60 {
                let y = ((now - began) * 700.0 + i as f64 * 97.0) as i32 % 620;
                let x = 100 + (i * 5 % 7) * 45;
                context.ClearView(&view, &[0.9, 0.9, 0.95, 1.0], Some(&[RECT { left: x, top: y, right: x + 42, bottom: y + 10 }]));
            }
            let lit = if held.load(Ordering::Relaxed) { [1.0; 4] } else { [0.0, 0.0, 0.0, 1.0] };
            context.ClearView(&view, &lit, Some(&[RECT { left: 0, top: 0, right: 64, bottom: 64 }]));
            let (interval, how) = if vsync { (1, DXGI_PRESENT(0)) } else { (0, DXGI_PRESENT_ALLOW_TEARING) };
            chain.Present(interval, how).ok()?;
        }
        let mut gaps: Vec<f64> = frames.windows(2).map(|w| (w[1] - w[0]) * 1000.0).skip(30).collect();
        let total = gaps.len();
        gaps.sort_by(f64::total_cmp);
        let usual = gaps[total / 2];
        let late = gaps.iter().filter(|g| **g > usual * 1.6).count();
        println!("{total}コマ ふつう {usual:.2}ms 遅れ {late}回（{:.3}%） 最長 {:.1}ms", late as f64 / total as f64 * 100.0, gaps[total - 1]);
    }
    Ok(())
}
