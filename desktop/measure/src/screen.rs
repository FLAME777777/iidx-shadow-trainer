use std::sync::atomic::{AtomicBool, Ordering};

use shadow_core::clock::ticks_to_sec;
use windows::Win32::Foundation::{HMODULE, RECT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BOX, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ, D3D11_MAPPED_SUBRESOURCE, D3D11_SDK_VERSION,
    D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING, D3D11CreateDevice, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO, IDXGIAdapter, IDXGIFactory1, IDXGIOutput, IDXGIOutput1,
};
use windows::core::Interface;

/// 画面の `area` の明るさ（0〜255）を、画面が変わるたびに記録する。時刻は、画面に出した瞬間のもの
pub fn watch(area: RECT, stop: &AtomicBool) -> Result<(Vec<(f64, f32)>, String), String> {
    unsafe { watch_inner(area, stop) }.map_err(|e| format!("画面の取り込み: {e}"))
}

unsafe fn output_at(x: i32, y: i32) -> windows::core::Result<(IDXGIAdapter, IDXGIOutput, RECT)> {
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        let mut a = 0;
        loop {
            let adapter = factory.EnumAdapters(a)?;
            a += 1;
            let mut o = 0;
            while let Ok(output) = adapter.EnumOutputs(o) {
                o += 1;
                let r = output.GetDesc()?.DesktopCoordinates;
                if (r.left..r.right).contains(&x) && (r.top..r.bottom).contains(&y) {
                    return Ok((adapter, output, r));
                }
            }
        }
    }
}

unsafe fn watch_inner(area: RECT, stop: &AtomicBool) -> windows::core::Result<(Vec<(f64, f32)>, String)> {
    unsafe {
        let (adapter, output, desktop) = output_at(area.left, area.top)?;
        let (mut device, mut context) = (None, None);
        D3D11CreateDevice(
            &adapter,
            D3D_DRIVER_TYPE_UNKNOWN,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
        let (device, context) = (device.unwrap(), context.unwrap());
        let duplication = output.cast::<IDXGIOutput1>()?.DuplicateOutput(&device)?;
        let mode = duplication.GetDesc().ModeDesc;
        let hz = mode.RefreshRate.Numerator as f64 / mode.RefreshRate.Denominator.max(1) as f64;
        let (w, h) = ((area.right - area.left) as u32, (area.bottom - area.top) as u32);
        let (left, top) = ((area.left - desktop.left) as u32, (area.top - desktop.top) as u32);
        let source = D3D11_BOX { left, top, front: 0, right: left + w, bottom: top + h, back: 1 };
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_STAGING,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            ..Default::default()
        };
        let mut staging: Option<ID3D11Texture2D> = None;
        device.CreateTexture2D(&desc, None, Some(&mut staging))?;
        let staging = staging.unwrap();

        let mut levels = Vec::new();
        while !stop.load(Ordering::Relaxed) {
            let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
            let mut resource = None;
            match duplication.AcquireNextFrame(50, &mut info, &mut resource) {
                Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => continue,
                other => other?,
            }
            // マウスだけが動いたときは、画面の時刻が 0 になる
            if info.LastPresentTime != 0
                && let Some(resource) = resource
            {
                let frame: ID3D11Texture2D = resource.cast()?;
                context.CopySubresourceRegion(&staging, 0, 0, 0, 0, &frame, 0, Some(&source));
                let mut map = D3D11_MAPPED_SUBRESOURCE::default();
                context.Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
                let mut sum = 0u64;
                for y in 0..h {
                    let row = std::slice::from_raw_parts(map.pData.cast::<u8>().add((y * map.RowPitch) as usize), w as usize * 4);
                    sum += row.as_chunks::<4>().0.iter().map(|p| p[0] as u64 + p[1] as u64 + p[2] as u64).sum::<u64>();
                }
                context.Unmap(&staging, 0);
                levels.push((ticks_to_sec(info.LastPresentTime), sum as f32 / (w * h * 3) as f32));
            }
            duplication.ReleaseFrame()?;
        }
        Ok((levels, format!("{}x{} {hz:.1}Hz", mode.Width, mode.Height)))
    }
}
