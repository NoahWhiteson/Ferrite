use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener};
use std::time::{Duration, Instant};

const REDIRECT_PATH: &str = "/auth/callback";
const LISTEN_ADDR: &str = "127.0.0.1:1455";
const APP_NAME: &str = "Ferrite";

fn oauth_callback_page(success: bool) -> String {
    let (title, headline, sub) = if success {
        (
            "Signed in",
            "You’re all set.",
            format!("Close this tab and switch back to {APP_NAME}."),
        )
    } else {
        (
            "Sign-in didn’t work",
            "Try again from the app.",
            format!("Close this tab and start sign-in again in {APP_NAME}."),
        )
    };

    let icon = if success { "✓" } else { "×" };
    let icon_class = if success { "ok" } else { "err" };

    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title} · {APP_NAME}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
  <style>
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      font-size: 15px;
      line-height: 1.5;
      color: #171717;
      background: #f4f4f5;
      -webkit-font-smoothing: antialiased;
    }}
    main {{
      width: 100%;
      max-width: 360px;
      padding: 32px 28px;
      text-align: center;
      background: #fff;
      border: 1px solid #e4e4e7;
      border-radius: 16px;
      box-shadow: 0 1px 2px rgba(0,0,0,.04);
    }}
    .icon {{
      width: 44px;
      height: 44px;
      margin: 0 auto 20px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      font-size: 20px;
      font-weight: 600;
      line-height: 1;
    }}
    .icon.ok {{ background: #ecfdf3; color: #027a48; }}
    .icon.err {{ background: #fef3f2; color: #b42318; }}
    h1 {{
      font-size: 17px;
      font-weight: 600;
      letter-spacing: -0.02em;
      margin-bottom: 6px;
    }}
    p {{ color: #52525b; font-size: 14px; }}
    .brand {{
      margin-top: 20px;
      padding-top: 20px;
      border-top: 1px solid #f4f4f5;
      font-size: 12px;
      font-weight: 500;
      color: #a1a1aa;
      letter-spacing: 0.02em;
    }}
  </style>
</head>
<body>
  <main>
    <div class="icon {icon_class}">{icon}</div>
    <h1>{headline}</h1>
    <p>{sub}</p>
    <p class="brand">{APP_NAME}</p>
  </main>
</body>
</html>"#
    )
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthCallbackResult {
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
}

fn parse_request_first_line(buf: &str) -> Option<(String, String)> {
    let line = buf.lines().next()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?;
    if method != "GET" {
        return None;
    }
    let path_q = parts.next()?;
    let path = path_q.split('?').next()?.to_string();
    Some((path.to_string(), path_q.to_string()))
}

fn query_param(query: &str, key: &str) -> Option<String> {
    let q = query.split('?').nth(1)?;
    for pair in q.split('&') {
        let mut kv = pair.splitn(2, '=');
        let k = kv.next()?;
        if k == key {
            return Some(
                kv.next()
                    .map(|v| urlencoding_decode(v))
                    .unwrap_or_default(),
            );
        }
    }
    None
}

fn urlencoding_decode(input: &str) -> String {
    let mut out = String::new();
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(
                std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""),
                16,
            ) {
                out.push(byte as char);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(' ');
        } else {
            out.push(bytes[i] as char);
        }
        i += 1;
    }
    out
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn write_http_response(stream: &mut std::net::TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
}

fn listen_openai_oauth_callback_blocking(
    state: String,
) -> Result<OAuthCallbackResult, String> {
    let listener =
        TcpListener::bind(LISTEN_ADDR).map_err(|e| format!("Could not bind {LISTEN_ADDR}: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| e.to_string())?;

    let deadline = Instant::now() + Duration::from_secs(300);

    loop {
        if Instant::now() >= deadline {
            return Err("OAuth timed out. Try again.".into());
        }

        match listener.accept() {
            Ok((mut stream, _addr)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = vec![0u8; 8192];
                let n = stream
                    .read(&mut buf)
                    .map_err(|e| format!("Read callback: {e}"))?;
                let req = String::from_utf8_lossy(&buf[..n]);

                let Some((path, path_q)) = parse_request_first_line(&req) else {
                    write_http_response(
                        &mut stream,
                        "400 Bad Request",
                        "<p>Bad request</p>",
                    );
                    continue;
                };

                if path != REDIRECT_PATH {
                    write_http_response(&mut stream, "404 Not Found", "<p>Not found</p>");
                    continue;
                }

                if let Some(err) = query_param(&path_q, "error") {
                    write_http_response(
                        &mut stream,
                        "200 OK",
                        &oauth_callback_page(false),
                    );
                    return Err(err);
                }

                let Some(got_state) = query_param(&path_q, "state") else {
                    write_http_response(&mut stream, "400 Bad Request", "<p>Missing state</p>");
                    continue;
                };

                if !constant_time_eq(&got_state, &state) {
                    write_http_response(&mut stream, "400 Bad Request", "<p>Invalid state</p>");
                    continue;
                }

                let Some(code) = query_param(&path_q, "code") else {
                    write_http_response(&mut stream, "400 Bad Request", "<p>Missing code</p>");
                    continue;
                };

                write_http_response(
                    &mut stream,
                    "200 OK",
                    &oauth_callback_page(true),
                );

                let client_id = query_param(&path_q, "client_id");

                return Ok(OAuthCallbackResult { code, client_id });
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => return Err(format!("Accept failed: {e}")),
        }
    }
}

#[tauri::command]
pub async fn listen_openai_oauth_callback(
    state: String,
) -> Result<OAuthCallbackResult, String> {
    tauri::async_runtime::spawn_blocking(move || listen_openai_oauth_callback_blocking(state))
        .await
        .map_err(|e| format!("OAuth listener stopped: {e}"))?
}

#[allow(dead_code)]
fn _assert_listen_addr() {
    let _: SocketAddr = LISTEN_ADDR.parse().unwrap();
}