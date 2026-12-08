use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE},
    Engine as _,
};

use crate::codex_auth::load_codex_file_tokens;
use serde_json::Value;

const USAGE_URL: &str = "https://chatgpt.com/backend-api/wham/usage";
const CHATGPT_ORIGIN: &str = "https://chatgpt.com";
const DESKTOP_UA: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

fn pad_base64_url(input: &str) -> String {
    let rem = input.len() % 4;
    if rem == 0 {
        return input.to_string();
    }
    format!("{}{}", input, "=".repeat(4 - rem))
}

fn jwt_payload_json(token: &str) -> Option<Value> {
    let payload_b64 = token.split('.').nth(1)?;
    let padded = pad_base64_url(payload_b64);
    let bytes = URL_SAFE
        .decode(padded.as_bytes())
        .ok()
        .or_else(|| STANDARD.decode(padded.as_bytes()).ok())?;
    serde_json::from_slice(&bytes).ok()
}

fn chatgpt_account_id_from_token(access_token: &str) -> Option<String> {
    let v = jwt_payload_json(access_token)?;
    v.get("https://api.openai.com/auth")
        .and_then(|auth| auth.get("chatgpt_account_id"))
        .and_then(|id| id.as_str())
        .map(String::from)
}

pub(crate) struct ResolvedAuth {
    pub(crate) access_token: String,
    pub(crate) account_id: String,
    source: &'static str,
}

pub(crate) fn resolve_auth(
    access_token: Option<String>,
    account_id: Option<String>,
) -> Result<ResolvedAuth, String> {
    if let Some(token) = access_token.filter(|t| !t.trim().is_empty()) {
        let mut acct = account_id.unwrap_or_default().trim().to_string();
        if acct.is_empty() {
            acct = chatgpt_account_id_from_token(&token).unwrap_or_default();
        }
        return Ok(ResolvedAuth {
            access_token: token,
            account_id: acct,
            source: "app_oauth",
        });
    }

    if let Some(file) = load_codex_file_tokens() {
        let mut acct = file.account_id.unwrap_or_default();
        if acct.is_empty() {
            acct = chatgpt_account_id_from_token(&file.access_token).unwrap_or_default();
        }
        return Ok(ResolvedAuth {
            access_token: file.access_token,
            account_id: acct,
            source: "codex_cli_file",
        });
    }

    Err("Sign in with ChatGPT under Models.".to_string())
}

async fn fetch_usage_once(
    client: &reqwest::Client,
    access_token: &str,
    account_id: &str,
    originator: &str,
) -> Result<CodexUsageSnapshot, String> {
    let mut req = client
        .get(USAGE_URL)
        .header("Authorization", format!("Bearer {access_token}"))
        .header("Accept", "application/json")
        .header("Referer", format!("{CHATGPT_ORIGIN}/"))
        .header("Origin", CHATGPT_ORIGIN)
        .header("originator", originator);

    if !account_id.is_empty() {
        req = req.header("ChatGPT-Account-Id", account_id);
    }

    let res = req
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let status = res.status();
    let body = res.text().await.map_err(|e| e.to_string())?;

    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err(format!(
            "Unauthorized ({originator}): {}",
            truncate(&body, 160)
        ));
    }
    if !status.is_success() {
        return Err(format!(
            "HTTP {status} ({originator}): {}",
            truncate(&body, 200)
        ));
    }

    let v: Value =
        serde_json::from_str(&body).map_err(|e| format!("Parse error: {e}"))?;

    let snap = snapshot_from_value(&v);
    if snap.five_hour.is_none() && snap.weekly.is_none() {
        return Err(format!(
            "No limit windows in response: {}",
            truncate(&body, 160)
        ));
    }

    Ok(snap)
}

#[derive(Debug, serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UsageLimitWindow {
    pub used_percent: f64,
    pub window_seconds: i64,
    pub reset_after_seconds: i64,
    pub reset_at: i64,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexUsageSnapshot {
    pub plan_type: Option<String>,
    pub five_hour: Option<UsageLimitWindow>,
    pub weekly: Option<UsageLimitWindow>,
    pub limit_reached: bool,
}

fn json_f64(v: &Value, keys: &[&str]) -> Option<f64> {
    for key in keys {
        let Some(raw) = v.get(*key) else {
            continue;
        };
        if let Some(n) = raw.as_f64() {
            return Some(n);
        }
        if let Some(n) = raw.as_i64() {
            return Some(n as f64);
        }
        if let Some(n) = raw.as_u64() {
            return Some(n as f64);
        }
    }
    None
}

fn json_i64(v: &Value, keys: &[&str]) -> Option<i64> {
    for key in keys {
        let Some(raw) = v.get(*key) else {
            continue;
        };
        if let Some(n) = raw.as_i64() {
            return Some(n);
        }
        if let Some(n) = raw.as_u64() {
            return Some(n as i64);
        }
        if let Some(n) = raw.as_f64() {
            return Some(n as i64);
        }
    }
    None
}

fn window_from_value(obj: &Value) -> Option<UsageLimitWindow> {
    let used_percent = json_f64(obj, &["used_percent", "usedPercent"])?;
    let window_seconds = json_i64(obj, &["limit_window_seconds", "limitWindowSeconds"])
        .unwrap_or(0);
    let reset_at = json_i64(obj, &["reset_at", "resetAt"]).unwrap_or(0);
    let mut reset_after =
        json_i64(obj, &["reset_after_seconds", "resetAfterSeconds"]).unwrap_or(0);
    if reset_after <= 0 && reset_at > 0 {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        reset_after = (reset_at - now).max(0);
    }
    Some(UsageLimitWindow {
        used_percent: used_percent.clamp(0.0, 150.0),
        window_seconds,
        reset_after_seconds: reset_after,
        reset_at,
    })
}

fn push_windows_from_rate_limit(obj: &Value, out: &mut Vec<UsageLimitWindow>) {
    if let Some(p) = obj.get("primary_window").or(obj.get("primaryWindow")) {
        if let Some(w) = window_from_value(p) {
            out.push(w);
        }
    }
    if let Some(s) = obj.get("secondary_window").or(obj.get("secondaryWindow")) {
        if let Some(w) = window_from_value(s) {
            out.push(w);
        }
    }
}

fn classify_windows(windows: Vec<UsageLimitWindow>) -> (Option<UsageLimitWindow>, Option<UsageLimitWindow>) {
    let mut five_hour = None;
    let mut weekly = None;

    for w in windows {
        let secs = w.window_seconds;
        if secs == 18_000 || secs == 300 * 60 {
            five_hour = Some(w);
            continue;
        }
        if secs == 604_800 || secs == 10_080 * 60 {
            weekly = Some(w);
            continue;
        }
        if secs > 0 && secs <= 86_400 * 2 && five_hour.is_none() {
            five_hour = Some(w);
            continue;
        }
        if secs > 86_400 && weekly.is_none() {
            weekly = Some(w);
        }
    }

    (five_hour, weekly)
}

fn snapshot_from_value(v: &Value) -> CodexUsageSnapshot {
    let plan_type = v
        .get("plan_type")
        .or(v.get("planType"))
        .and_then(|p| p.as_str())
        .map(String::from);

    let mut windows: Vec<UsageLimitWindow> = Vec::new();

    if let Some(rl) = v.get("rate_limit").or(v.get("rateLimit")) {
        push_windows_from_rate_limit(rl, &mut windows);
    }
    if let Some(crl) = v.get("code_review_rate_limit").or(v.get("codeReviewRateLimit")) {
        push_windows_from_rate_limit(crl, &mut windows);
    }
    if let Some(extra) = v
        .get("additional_rate_limits")
        .or(v.get("additionalRateLimits"))
        .and_then(|a| a.as_array())
    {
        for item in extra {
            if let Some(rl) = item.get("rate_limit").or(item.get("rateLimit")) {
                push_windows_from_rate_limit(rl, &mut windows);
            }
        }
    }

    let (five_hour, weekly) = classify_windows(windows);

    let limit_reached = v
        .get("rate_limit")
        .or(v.get("rateLimit"))
        .and_then(|rl| rl.get("limit_reached").or(rl.get("limitReached")))
        .and_then(|b| b.as_bool())
        .unwrap_or(false);

    CodexUsageSnapshot {
        plan_type,
        five_hour,
        weekly,
        limit_reached,
    }
}

#[tauri::command]
pub async fn fetch_codex_usage(
    access_token: Option<String>,
    account_id: Option<String>,
) -> Result<CodexUsageSnapshot, String> {
    let auth = resolve_auth(access_token, account_id)?;

    let client = reqwest::Client::builder()
        .cookie_store(true)
        .connect_timeout(std::time::Duration::from_secs(12))
        .timeout(std::time::Duration::from_secs(20))
        .user_agent(DESKTOP_UA)
        .build()
        .map_err(|e| e.to_string())?;

    let _ = client
        .get(CHATGPT_ORIGIN)
        .header("Accept", "text/html,application/xhtml+xml")
        .send()
        .await;

    const ORIGINATORS: &[&str] = &["codex_cli_rs", "ferrite", "Codex Desktop"];
    let mut last_err = String::from("Usage request failed.");

    for originator in ORIGINATORS {
        match fetch_usage_once(
            &client,
            &auth.access_token,
            &auth.account_id,
            originator,
        )
        .await
        {
            Ok(snap) => return Ok(snap),
            Err(e) => last_err = e,
        }
    }

    Err(format!(
        "{} (auth: {})",
        last_err,
        auth.source
    ))
}

#[tauri::command]
pub fn detect_codex_cli_auth() -> bool {
    load_codex_file_tokens().is_some()
}

fn truncate(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    format!("{}…", &s[..max])
}