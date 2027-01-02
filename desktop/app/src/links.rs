//! 配布元からの読み込み。利用者が押したときだけ、1つずつ行う
use std::io::Read;
use std::net::{IpAddr, ToSocketAddrs};
use std::sync::{Mutex, OnceLock};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{State, Url};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use ureq::Agent;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

use crate::archives::{unpack, wanted as is_wanted};
use crate::{Done, text};

const MAX_DOWNLOAD: u64 = 500 * 1024 * 1024;
const MAX_HOPS: usize = 8;
#[derive(Default)]
pub struct Links {
    /// やめると増える。それより前に始めた読み込みは止まる
    turn: AtomicU32,
    /// 展開は1つずつ
    unpacking: Mutex<()>,
}

#[derive(Clone, Serialize)]
pub struct Progress {
    done: u64,
    total: Option<u64>,
}

/// 家の中の機器や、この PC の中の別のサービスは指せない
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, ..] = v.octets();
            !(v.is_private() || v.is_loopback() || v.is_link_local() || v.is_unspecified() || v.is_multicast() || a == 0 || a >= 240 || (a == 100 && (64..128).contains(&b)))
        }
        IpAddr::V6(v) => match v.to_ipv4_mapped() {
            Some(v4) => is_public(v4.into()),
            None => !(v.is_loopback() || v.is_unspecified() || v.is_multicast() || v.is_unique_local() || v.is_unicast_link_local()),
        },
    }
}

fn check(url: &Url, local: bool) -> Done {
    if !matches!(url.scheme(), "http" | "https") {
        return Err("http か https のリンクだけ読み込めます".into());
    }
    let host = url.host_str().ok_or("リンクが正しくありません")?;
    let at = (host.trim_matches(['[', ']']), url.port_or_known_default().unwrap_or(80));
    let mut found = at.to_socket_addrs().map_err(|_| "配布元が見つかりません（リンクが切れているか、通信できません）")?.peekable();
    if found.peek().is_none() || (!local && found.any(|a| !is_public(a.ip()))) {
        return Err("この場所からは読み込めません".into());
    }
    Ok(())
}

/// 転送先。ブラウザと同じ決まり（WHATWG URL）で読む。空白・角かっこ・日本語がそのまま書かれていても開ける
fn follow(from: &Url, to: &[u8]) -> Done<Url> {
    let mut text = String::new();
    for &b in to {
        if b.is_ascii() { text.push(b as char) } else { text.push_str(&format!("%{b:02X}")) }
    }
    from.join(text.trim()).map_err(|_| "転送先の場所が正しくありません".into())
}

#[derive(Debug)]
struct Page {
    url: String,
    kind: String,
    bytes: Vec<u8>,
}

fn agent() -> &'static Agent {
    static AGENT: OnceLock<Agent> = OnceLock::new();
    // 使い回す。同じ配布元へ、つなぎ直す時間がかからない
    AGENT.get_or_init(|| {
        let tls = TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build();
        Agent::config_builder()
            .tls_config(tls)
            .http_status_as_error(false)
            .max_redirects(0)
            .max_redirects_will_error(false)
            .user_agent("Mozilla/5.0 (compatible; bms-link-reader/1.0)")
            .timeout_connect(Some(Duration::from_secs(10)))
            .timeout_recv_response(Some(Duration::from_secs(30)))
            .timeout_global(Some(Duration::from_secs(600)))
            .build()
            .into()
    })
}

type Answer = ureq::http::Response<ureq::Body>;

/// ブラウザが送るものと同じ種類の見出しを付ける。リンク元を見て断る配布元があるので、どのページから来たかも伝える
fn ask(url: &Url, from: Option<&str>, range: Option<(u64, u64)>) -> Result<Answer, ureq::Error> {
    let mut call = agent().get(url.as_str()).header("accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8").header("accept-language", "ja,en;q=0.8");
    if let Some(from) = from {
        call = call.header("referer", from);
    }
    if let Some((a, b)) = range {
        // 圧縮して送られると、位置が合わない
        call = call.header("range", format!("bytes={a}-{}", b - 1)).header("accept-encoding", "identity");
    }
    call.call()
}

fn head(answer: &Answer, name: &str) -> Option<String> {
    answer.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string)
}

/// 分けて受け取るかを決めるまでの時間と、残りの大きさ
const SLOW: Duration = Duration::from_millis(700);
const WORTH: u64 = 1024 * 1024;
const LANES: usize = 4;
const PIECE: u64 = 512 * 1024;

fn piece(url: &Url, from: Option<&str>, a: u64, b: u64, stopped: &(impl Fn() -> bool + Sync)) -> Done<Vec<u8>> {
    let answer = ask(url, from, Some((a, b))).map_err(text)?;
    if answer.status().as_u16() != 206 || head(&answer, "content-range").is_none_or(|r| !r.starts_with(&format!("bytes {a}-"))) {
        return Err(format!("HTTP {}", answer.status().as_u16()));
    }
    let mut reader = answer.into_body().into_reader().take(b - a);
    let mut out = Vec::with_capacity(usize::try_from(b - a).unwrap_or(0));
    let mut part = vec![0; 64 * 1024];
    loop {
        if stopped() {
            return Err("読み込みをやめました".into());
        }
        match reader.read(&mut part).map_err(text)? {
            0 => break,
            n => out.extend_from_slice(&part[..n]),
        }
    }
    if out.len() as u64 == b - a { Ok(out) } else { Err("短い".into()) }
}

fn le(bytes: &[u8], at: usize, n: usize) -> Option<u64> {
    Some(bytes.get(at..at + n)?.iter().rev().fold(0, |v, &b| v << 8 | u64::from(b)))
}

/// zip の目次から、譜面と音のある範囲だけを選ぶ。読めない形なら None（全部を受け取る）
fn needed(tail: &[u8], start: u64, total: u64) -> Option<Vec<(u64, u64)>> {
    let end = (0..tail.len().saturating_sub(21)).rev().find(|&i| tail[i..].starts_with(b"PK\x05\x06"))?;
    let count = le(tail, end + 10, 2)?;
    let list = le(tail, end + 16, 4)?;
    let mut at = usize::try_from(list.checked_sub(start)?).ok()?;
    let mut entries = Vec::new();
    for _ in 0..count {
        if le(tail, at, 4)? != 0x0201_4b50 {
            return None;
        }
        let (name, extra, note) = (le(tail, at + 28, 2)? as usize, le(tail, at + 30, 2)? as usize, le(tail, at + 32, 2)? as usize);
        let path = tail.get(at + 46..at + 46 + name)?;
        entries.push((le(tail, at + 42, 4)?, is_wanted(&String::from_utf8_lossy(path))));
        at += 46 + name + extra + note;
    }
    entries.sort_unstable();
    let mut out: Vec<(u64, u64)> = Vec::new();
    for (i, &(from, want)) in entries.iter().enumerate() {
        let to = entries.get(i + 1).map_or(list, |e| e.0);
        if !want || to <= from {
            continue;
        }
        match out.last_mut() {
            Some(last) if last.1 == from => last.1 = to,
            _ => out.push((from, to)),
        }
    }
    out.push((list, total));
    Some(out)
}

/// 遅い配布元から、残りを分けて同時に受け取る。受け取らなかった所（zip の中の動画など）は 0 のまま
fn in_pieces(url: &Url, from: Option<&str>, mut got: Vec<u8>, total: u64, stopped: &(impl Fn() -> bool + Sync), told: &mut impl FnMut(Progress)) -> Done<Vec<u8>> {
    let have = got.len() as u64;
    let is_zip = got.starts_with(b"PK");
    got.resize(usize::try_from(total).map_err(text)?, 0);
    let mut ranges = vec![(have, total)];
    if is_zip {
        let start = total.saturating_sub(256 * 1024).max(have);
        let tail = piece(url, from, start, total, stopped)?;
        ranges = needed(&tail, start, total).unwrap_or(ranges);
        got[start as usize..].copy_from_slice(&tail);
        ranges = ranges.into_iter().map(|(a, b)| (a.max(have), b.min(start))).collect();
    }
    let mut todo: Vec<(u64, u64)> = Vec::new();
    for (mut a, b) in ranges {
        while a < b {
            let to = b.min(a + PIECE);
            todo.push((a, to));
            a = to;
        }
    }
    let want = have + todo.iter().map(|(a, b)| b - a).sum::<u64>();
    todo.reverse();
    let todo = Mutex::new(todo);
    let (send, take) = std::sync::mpsc::channel();
    let mut done = have;
    std::thread::scope(|s| {
        for _ in 0..LANES {
            let (send, todo) = (send.clone(), &todo);
            s.spawn(move || {
                let mut failed = 0;
                loop {
                    let Some((a, b)) = todo.lock().ok().and_then(|mut t| t.pop()) else { return };
                    match piece(url, from, a, b, stopped) {
                        Ok(part) => {
                            failed = 0;
                            if send.send((a, part)).is_err() {
                                return;
                            }
                        }
                        // 本数を断られたら、この1本だけ降りて、残りに任せる
                        Err(_) => {
                            if let Ok(mut t) = todo.lock() {
                                t.push((a, b));
                            }
                            failed += 1;
                            if failed == 3 || stopped() {
                                return;
                            }
                            std::thread::sleep(Duration::from_millis(500));
                        }
                    }
                }
            });
        }
        drop(send);
        for (a, part) in take {
            done += part.len() as u64;
            got[a as usize..a as usize + part.len()].copy_from_slice(&part);
            told(Progress { done, total: Some(want) });
        }
    });
    if stopped() {
        Err("読み込みをやめました".into())
    } else if done == want {
        Ok(got)
    } else {
        Err("途中で切れました".into())
    }
}

fn download(url: &str, from: Option<&str>, local: bool, stopped: &(impl Fn() -> bool + Sync), mut told: impl FnMut(Progress)) -> Done<Page> {
    let mut url = Url::parse(url.trim()).map_err(|_| "リンクが正しくありません")?;
    let mut split = true;
    let mut hops = 0;
    while hops < MAX_HOPS {
        check(&url, local)?;
        let mut answer = ask(&url, from, None);
        if answer.is_err() && url.scheme() == "http" && !local {
            // 今のブラウザは、http でつながらなければ https で開く
            let mut safe = url.clone();
            if safe.set_scheme("https").is_ok() && let Ok(again) = ask(&safe, from, None) {
                url = safe;
                answer = Ok(again);
            }
        }
        let answer = answer.map_err(|e| format!("読み込めませんでした（{e}）"))?;
        let status = answer.status();
        if status.is_redirection()
            && let Some(to) = answer.headers().get("location")
        {
            url = follow(&url, to.as_bytes())?;
            hops += 1;
            continue;
        }
        if !status.is_success() {
            return Err(format!("配布元が HTTP {} を返しました", status.as_u16()));
        }
        let packed = head(&answer, "content-encoding").is_some();
        let total: Option<u64> = head(&answer, "content-length").and_then(|v| v.parse().ok()).filter(|_| !packed);
        if total.is_some_and(|t| t > MAX_DOWNLOAD) {
            return Err("ファイルが大きすぎます（500MB まで）".into());
        }
        let can_split = split && head(&answer, "accept-ranges").as_deref() == Some("bytes");
        let kind = head(&answer, "content-type").unwrap_or_default();
        let mut reader = answer.into_body().into_reader();
        let mut bytes = Vec::new();
        let mut part = vec![0; 256 * 1024];
        let started = Instant::now();
        let mut last = started;
        loop {
            if stopped() {
                return Err("読み込みをやめました".into());
            }
            let n = reader.read(&mut part).map_err(|e| format!("途中で切れました（{e}）"))?;
            if n == 0 {
                break;
            }
            bytes.extend_from_slice(&part[..n]);
            if bytes.len() as u64 > MAX_DOWNLOAD {
                return Err("ファイルが大きすぎます（500MB まで）".into());
            }
            if last.elapsed() > Duration::from_millis(200) {
                last = Instant::now();
                told(Progress { done: bytes.len() as u64, total });
            }
            let done = bytes.len() as u64;
            if let Some(total) = total.filter(|t| can_split && started.elapsed() > SLOW && t.saturating_sub(done) > WORTH)
                // 残りが、今までと同じ速さで1秒もかからないなら、そのまま待つ
                && (total - done) as f64 / done as f64 * started.elapsed().as_secs_f64() > 1.0
            {
                drop(reader);
                match in_pieces(&url, from, std::mem::take(&mut bytes), total, stopped, &mut told) {
                    Ok(bytes) => return Ok(Page { url: url.to_string(), kind, bytes }),
                    Err(e) if stopped() => return Err(e),
                    Err(_) => break,
                }
            }
        }
        if bytes.is_empty() && split && can_split && total != Some(0) {
            // 分けて受け取れない配布元だった。1本で、初めから受け取り直す
            split = false;
            continue;
        }
        return Ok(Page { url: url.to_string(), kind, bytes });
    }
    Err("転送が多すぎます".into())
}

fn framed(name: &str, bytes: &[u8], out: &mut Vec<u8>) {
    out.extend_from_slice(&(name.len() as u32).to_le_bytes());
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
}

/// 答えは、[場所の長さ][場所][中身の長さ][中身]。場所は「転送された先の URL 改行 種類」
#[tauri::command(async)]
pub fn link_fetch(links: State<Links>, url: &str, from: Option<&str>, progress: Channel<Progress>) -> Done<Response> {
    let turn = links.turn.load(Ordering::SeqCst);
    // 自動の検証だけが、この PC の中のサーバーを使う
    let local = std::env::var_os("SHADOW_TRAINER_LOCAL_LINKS").is_some();
    let page = download(url, from, local, &|| links.turn.load(Ordering::SeqCst) != turn, |p| {
        let _ = progress.send(p);
    })?;
    let mut out = Vec::with_capacity(page.bytes.len() + 1024);
    framed(&format!("{}\n{}", page.url, page.kind), &page.bytes, &mut out);
    Ok(Response::new(out))
}

#[tauri::command]
pub fn link_cancel(links: State<Links>) {
    links.turn.fetch_add(1, Ordering::SeqCst);
}

#[link(name = "shell32")]
unsafe extern "system" {
    fn ShellExecuteW(window: *mut core::ffi::c_void, verb: *const u16, file: *const u16, arguments: *const u16, folder: *const u16, show: i32) -> isize;
}

/// Windows に、いつものブラウザで開くよう頼む。Web の場所だけを通す
#[tauri::command(async)]
pub fn link_open(url: &str) -> Done {
    let url = web_place(url)?;
    // 自動の検証では、利用者のブラウザを開かない
    if let Some(log) = std::env::var_os("SHADOW_TRAINER_OPENED_LINKS") {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new().create(true).append(true).open(log).map_err(text)?;
        return writeln!(file, "{url}").map_err(text);
    }
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (verb, file) = (wide("open"), wide(url.as_str()));
    // SAFETY: どちらの文字列も 0 で終わり、呼び出しの間は生きている
    let answer = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), std::ptr::null(), 1) };
    if answer > 32 { Ok(()) } else { Err("ブラウザを開けませんでした".into()) }
}

fn web_place(url: &str) -> Done<Url> {
    Url::parse(url).ok().filter(|u| matches!(u.scheme(), "http" | "https") && u.has_host()).ok_or_else(|| "http か https のリンクだけ開けます".into())
}

#[tauri::command(async)]
pub fn archive_unpack(links: State<Links>, request: Request) -> Done<Response> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("書庫の中身がない".into()) };
    let _one = links.unpacking.lock().map_err(text)?;
    let mut answer = Vec::new();
    for (name, body) in unpack(bytes)? {
        framed(&name, &body, &mut answer);
    }
    Ok(Response::new(answer))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    #[test]
    fn only_public_places_can_be_read() {
        for bad in ["http://127.0.0.1/a", "http://localhost/a", "http://192.168.1.1/", "http://[::1]/", "http://169.254.1.1/", "http://0.0.0.0/", "file:///C:/a", "ftp://example.com/"] {
            assert!(check(&Url::parse(bad).unwrap(), false).is_err(), "{bad}");
        }
        assert!(is_public("8.8.8.8".parse().unwrap()));
        assert!(!is_public("::ffff:10.0.0.1".parse().unwrap()));
    }

    #[test]
    fn only_web_places_are_handed_to_windows() {
        assert!(web_place("https://a.example/曲 1").unwrap().as_str().is_ascii());
        for bad in ["file:///C:/Windows/System32/calc.exe", "calc.exe", "C:\\a.exe", "ms-settings:", "javascript:alert(1)"] {
            assert!(web_place(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn redirects_are_followed_like_a_browser() {
        let from = Url::parse("https://a.example/x/y?z=1").unwrap();
        for (to, want) in [
            ("/b", "https://a.example/b"),
            ("c.zip", "https://a.example/x/c.zip"),
            ("//d.example/e", "https://d.example/e"),
            ("http://f.example/", "http://f.example/"),
            ("https://a.example/[5vs7]Cosmic Raid_ogg[side 7].zip", "https://a.example/[5vs7]Cosmic%20Raid_ogg[side%207].zip"),
            ("/曲.zip", "https://a.example/%E6%9B%B2.zip"),
        ] {
            let to = follow(&from, to.as_bytes()).unwrap();
            assert_eq!(to.as_str(), want);
            assert!(to.as_str().parse::<tauri::http::Uri>().is_ok());
        }
    }

    /// 自作の配布元。slow は、1本あたりの速さを絞る。ranges は、分けて送れるか
    fn server(body: Vec<u8>, slow: bool, ranges: bool) -> (u16, std::sync::Arc<AtomicU32>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let sent = std::sync::Arc::new(AtomicU32::new(0));
        let count = sent.clone();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let (body, sent) = (body.clone(), sent.clone());
                std::thread::spawn(move || {
                    let mut request = [0; 4096];
                    let n = stream.read(&mut request).unwrap_or(0);
                    let asked = String::from_utf8_lossy(&request[..n]).to_lowercase();
                    let whole = (0, body.len());
                    let range = asked.split("range: bytes=").nth(1).and_then(|r| r.lines().next()).and_then(|r| r.split_once('-')).map(|(a, b)| (a.parse().unwrap(), b.trim().parse::<usize>().unwrap() + 1));
                    let (start, (a, b)) = match range {
                        _ if asked.starts_with("get /go ") => return drop(stream.write_all(b"HTTP/1.1 302 Found\r\nLocation: my file.zip\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")),
                        _ if asked.starts_with("get /none ") => return drop(stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")),
                        _ if asked.starts_with("get /from ") && !asked.contains("referer: http://page.example/") => return drop(stream.write_all(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")),
                        Some(r) if ranges => (format!("206 Partial Content\r\nContent-Range: bytes {}-{}/{}", r.0, r.1 - 1, body.len()), r),
                        _ => ("200 OK\r\nAccept-Ranges: bytes".to_string(), whole),
                    };
                    let head = format!("HTTP/1.1 {start}\r\nContent-Type: application/zip\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", b - a);
                    if stream.write_all(head.as_bytes()).is_err() {
                        return;
                    }
                    for part in body[a..b].chunks(64 * 1024) {
                        if stream.write_all(part).is_err() {
                            return;
                        }
                        sent.fetch_add(part.len() as u32, Ordering::SeqCst);
                        if slow {
                            std::thread::sleep(Duration::from_millis(50));
                        }
                    }
                });
            }
        });
        (port, count)
    }
    fn read(port: u16, path: &str, from: Option<&str>) -> Done<Page> {
        download(&format!("http://127.0.0.1:{port}/{path}"), from, true, &|| false, |_| {})
    }

    #[test]
    fn a_file_is_read_through_a_redirect_and_an_error_is_told() {
        let (port, _) = server(b"PK34".to_vec(), false, true);
        let page = read(port, "go", None).unwrap();
        assert_eq!((page.bytes.as_slice(), page.kind.as_str()), (b"PK34".as_slice(), "application/zip"));
        assert!(page.url.ends_with("/my%20file.zip"));
        assert!(read(port, "none", None).err().unwrap().contains("404"));
        assert!(read(port, "from", None).err().unwrap().contains("403"));
        assert!(read(port, "from", Some("http://page.example/")).is_ok());
        assert!(download(&format!("http://127.0.0.1:{port}/go"), None, false, &|| false, |_| {}).is_err());
    }

    #[test]
    fn a_slow_place_is_read_in_pieces_and_gives_the_same_bytes() {
        let body: Vec<u8> = (0..6_000_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
        let (port, _) = server(body.clone(), true, true);
        let started = Instant::now();
        assert!(read(port, "a", None).unwrap().bytes == body);
        // 1本なら、92回×50ms で 4.6秒かかる
        assert!(started.elapsed() < Duration::from_millis(3800), "{:?}", started.elapsed());
        let (port, _) = server(body.clone(), true, false);
        assert!(read(port, "a", None).unwrap().bytes == body, "分けられない所は、1本で受け取り直す");
    }

    /// 圧縮しない zip を作る
    fn zip(files: &[(&str, Vec<u8>)]) -> Vec<u8> {
        let (mut out, mut list) = (Vec::new(), Vec::new());
        for (name, body) in files {
            let sizes = [(body.len() as u32).to_le_bytes(), (body.len() as u32).to_le_bytes()].concat();
            let at = (out.len() as u32).to_le_bytes();
            let length = (name.len() as u16).to_le_bytes();
            out.extend([b"PK\x03\x04".as_slice(), &[0; 14], &sizes, &length, &[0; 2], name.as_bytes(), body].concat());
            list.extend([b"PK\x01\x02".as_slice(), &[0; 16], &sizes, &length, &[0; 12], &at, name.as_bytes()].concat());
        }
        let count = (files.len() as u16).to_le_bytes();
        let at = (out.len() as u32).to_le_bytes();
        let size = (list.len() as u32).to_le_bytes();
        out.extend(list);
        out.extend([b"PK\x05\x06".as_slice(), &[0; 4], &count, &count, &size, &at, &[0; 2]].concat());
        out
    }

    #[test]
    fn an_unused_file_inside_a_zip_is_left_behind() {
        let whole = zip(&[("a/1.ogg", vec![1; 900_000]), ("a/making.psd", vec![2; 5_000_000]), ("a/x.bms", vec![3; 50_000]), ("a/2.ogg", vec![4; 700_000])]);
        let (port, sent) = server(whole.clone(), true, true);
        let got = read(port, "a", None).unwrap().bytes;
        assert_eq!(got.len(), whole.len());
        let unused = whole.windows(4).position(|w| w == [2; 4]).unwrap()..whole.windows(4).rposition(|w| w == [2; 4]).unwrap() + 4;
        assert!(got[unused.end..] == whole[unused.end..] && got[..900_000] == whole[..900_000]);
        assert!(sent.load(Ordering::SeqCst) < 4_000_000, "{}", sent.load(Ordering::SeqCst));
    }
}
