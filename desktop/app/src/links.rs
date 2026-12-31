//! 配布元からの読み込み。利用者が押したときだけ、1つずつ行う
use std::io::Read;
use std::net::{IpAddr, ToSocketAddrs};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use tauri::http::Uri;
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use ureq::Agent;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

use crate::archives::unpack;
use crate::{Done, text};

const MAX_DOWNLOAD: u64 = 500 * 1024 * 1024;
const MAX_HOPS: usize = 8;
#[derive(Default)]
pub struct Links {
    /// 新しく始めるか、やめると増える。古い番号の読み込みは止まる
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

fn check(uri: &Uri, local: bool) -> Done {
    let port = match uri.scheme_str() {
        Some("http") => 80,
        Some("https") => 443,
        _ => return Err("http か https のリンクだけ読み込めます".into()),
    };
    let host = uri.host().ok_or("リンクが正しくありません")?;
    let at = (host.trim_matches(['[', ']']), uri.port_u16().unwrap_or(port));
    let mut found = at.to_socket_addrs().map_err(|_| "配布元が見つかりません（リンクが切れているか、通信できません）")?.peekable();
    if found.peek().is_none() || (!local && found.any(|a| !is_public(a.ip()))) {
        return Err("この場所からは読み込めません".into());
    }
    Ok(())
}

/// 転送先が、相対の書き方のことがある
fn follow(from: &Uri, to: &str) -> Done<Uri> {
    if to.starts_with("http://") || to.starts_with("https://") {
        return to.parse().map_err(text);
    }
    let base = format!("{}://{}", from.scheme_str().unwrap_or("https"), from.authority().map_or("", |a| a.as_str()));
    let path = if to.starts_with("//") {
        return format!("{}:{to}", from.scheme_str().unwrap_or("https")).parse().map_err(text);
    } else if to.starts_with('/') {
        to.to_string()
    } else {
        format!("{}/{to}", from.path().rsplit_once('/').map_or("", |(a, _)| a))
    };
    format!("{base}{path}").parse().map_err(text)
}

struct Page {
    url: String,
    kind: String,
    bytes: Vec<u8>,
}

fn download(url: &str, local: bool, stopped: impl Fn() -> bool, mut told: impl FnMut(Progress)) -> Done<Page> {
    let tls = TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build();
    let agent: Agent = Agent::config_builder()
        .tls_config(tls)
        .http_status_as_error(false)
        .max_redirects(0)
        .max_redirects_will_error(false)
        .user_agent("bms-link-reader/1.0")
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .timeout_global(Some(Duration::from_secs(600)))
        .build()
        .into();
    let mut uri: Uri = url.parse().map_err(|_| "リンクが正しくありません")?;
    for _ in 0..MAX_HOPS {
        check(&uri, local)?;
        let response = agent.get(&uri).call().map_err(|e| format!("読み込めませんでした（{e}）"))?;
        let head = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
        let status = response.status();
        if status.is_redirection()
            && let Some(to) = head("location")
        {
            uri = follow(&uri, &to)?;
            continue;
        }
        if !status.is_success() {
            return Err(format!("配布元が HTTP {} を返しました", status.as_u16()));
        }
        let total = head("content-length").and_then(|v| v.parse().ok());
        if total.is_some_and(|t: u64| t > MAX_DOWNLOAD) {
            return Err("ファイルが大きすぎます（500MB まで）".into());
        }
        let kind = head("content-type").unwrap_or_default();
        let mut reader = response.into_body().into_reader();
        let mut bytes = Vec::new();
        let mut part = vec![0; 256 * 1024];
        let mut last = Instant::now();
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
        }
        return Ok(Page { url: uri.to_string(), kind, bytes });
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
pub fn link_fetch(links: State<Links>, url: &str, progress: Channel<Progress>) -> Done<Response> {
    let turn = links.turn.fetch_add(1, Ordering::SeqCst) + 1;
    // 自動の検証だけが、この PC の中のサーバーを使う
    let local = std::env::var_os("SHADOW_TRAINER_LOCAL_LINKS").is_some();
    let page = download(url, local, || links.turn.load(Ordering::SeqCst) != turn, |p| {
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
            assert!(bad.parse::<Uri>().map_err(text).and_then(|u| check(&u, false)).is_err(), "{bad}");
        }
        assert!(is_public("8.8.8.8".parse().unwrap()));
        assert!(!is_public("::ffff:10.0.0.1".parse().unwrap()));
    }

    #[test]
    fn redirects_are_followed_and_checked() {
        let from: Uri = "https://a.example/x/y?z=1".parse().unwrap();
        for (to, want) in [("/b", "https://a.example/b"), ("c.zip", "https://a.example/x/c.zip"), ("//d.example/e", "https://d.example/e"), ("http://f.example/", "http://f.example/")] {
            assert_eq!(follow(&from, to).unwrap().to_string(), want);
        }
    }

    #[test]
    fn a_file_is_read_through_a_redirect_and_an_error_is_told() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in server.incoming().flatten() {
                let mut stream = stream;
                let mut request = [0; 2048];
                let n = stream.read(&mut request).unwrap();
                let line = String::from_utf8_lossy(&request[..n]).to_string();
                let answer = if line.starts_with("GET /go ") {
                    "HTTP/1.1 302 Found\r\nLocation: file.zip\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                } else if line.starts_with("GET /file.zip ") {
                    "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: 4\r\nConnection: close\r\n\r\nPK34"
                } else {
                    "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                };
                stream.write_all(answer.as_bytes()).unwrap();
            }
        });
        let get = |path: &str, local| download(&format!("http://127.0.0.1:{port}/{path}"), local, || false, |_| {});
        let page = get("go", true).unwrap();
        assert_eq!((page.bytes.as_slice(), page.kind.as_str()), (b"PK34".as_slice(), "application/zip"));
        assert!(page.url.ends_with("/file.zip"));
        assert!(get("none", true).err().unwrap().contains("404"));
        assert!(get("go", false).is_err());
    }
}
