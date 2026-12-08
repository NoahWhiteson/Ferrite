use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE},
    Engine as _,
};
use serde_json::Value;
use std::time::Duration;

pub const CODEX_OAUTH_CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";

const USERCODE_URL: &str = "https://auth.openai.com/api/accounts/deviceauth/usercode";
const DEVICE_POLL_URL: &str = "https://auth.openai.com/api/accounts/deviceauth/token";
const OAUTH_TOKEN_URL: &str = "https://auth.openai.com/oauth/token";
const DEVICE_REDIRECT: &str = "https://auth.openai.com/deviceauth/callback";
const DEVICE_VERIFY_URL: &str = "https://auth.openai.com/codex/device";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceAuthBegin {
    pub user_code: String,
    pub device_auth_id: String,
    pub interval_secs: u64,
    pub verify_url: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthTokensOut {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: u64,
    pub id_token: Option<String>,
    pub account_id: Option<String>,
    pub plan_type: Option<String>,
}

fn pad_b64(input: &str) -> String {
    let rem = input.len() % 4;
    if rem == 0 {
        return input.to_string();
    }
    format!("{}{}", input, "=".repeat(4 - rem))
}

fn jwt_claims(token: &str) -> Option<Value> {
    let part = token.split('.').nth(1)?;
    let padded = pad_b64(part);
    let bytes = URL_SAFE
        .decode(padded.as_bytes())
        .ok()
        .or_else(|| STANDARD.decode(padded.as_bytes()).ok())?;
    serde_json::from_slice(&bytes).ok()
}

fn metadata_from_tokens(id_token: &Option<String>, access_token: &str) -> (Option<String>, Option<String>) {
    for tok in id_token.as_deref().into_iter().chain(std::iter::once(access_token)) {
        let Some(v) = jwt_claims(tok) else {
            continue;
        };
        let auth = v.get("https://api.openai.com/auth");
        let account_id = auth
            .and_then(|a| a.get("chatgpt_account_id"))
            .and_then(|x| x.as_str())
            .map(String::from);
        let plan_type = auth
            .and_then(|a| a.get("chatgpt_plan_type"))
            .and_then(|x| x.as_str())
            .map(String::from);
        if account_id.is_some() || plan_type.is_some() {
            return (account_id, plan_type);
        }
    }
    (None, None)
}

async fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn openai_device_auth_begin() -> Result<DeviceAuthBegin, String> {
    let client = http_client().await?;
    let res = client
        .post(USERCODE_URL)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json")
        .json(&serde_json::json!({ "client_id": CODEX_OAUTH_CLIENT_ID }))
        .send()
        .await
        .map_err(|e| format!("Device code request failed: {e}"))?;

    let status = res.status();
    let body = res.text().await.map_err(|e| e.to_string())?;
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(
            "Device sign-in is not enabled for this account. Use browser sign-in instead."
                .into(),
        );
    }
    if !status.is_success() {
        return Err(format!("Device code failed ({status}): {body}"));
    }

    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let user_code = v
        .get("user_code")
        .or_else(|| v.get("usercode"))
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("Missing user_code: {body}"))?
        .to_string();
    let device_auth_id = v
        .get("device_auth_id")
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("Missing device_auth_id: {body}"))?
        .to_string();
    let interval_secs = v
        .get("interval")
        .and_then(|x| {
            x.as_u64()
                .or_else(|| x.as_str().and_then(|s| s.parse().ok()))
        })
        .unwrap_or(5)
        .max(2);

    Ok(DeviceAuthBegin {
        user_code,
        device_auth_id,
        interval_secs,
        verify_url: DEVICE_VERIFY_URL.to_string(),
    })
}

#[tauri::command]
pub async fn openai_device_auth_finish(
    device_auth_id: String,
    user_code: String,
) -> Result<OAuthTokensOut, String> {
    tauri::async_runtime::spawn_blocking(move || {
        device_auth_finish_blocking(device_auth_id, user_code)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn device_auth_finish_blocking(
    device_auth_id: String,
    user_code: String,
) -> Result<OAuthTokensOut, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;

    let deadline = std::time::Instant::now() + Duration::from_secs(15 * 60);
    let interval = Duration::from_secs(5);

    let poll_body = serde_json::json!({
        "device_auth_id": device_auth_id,
        "user_code": user_code,
    });

    let mut auth_code: Option<String> = None;
    let mut code_verifier: Option<String> = None;

    while std::time::Instant::now() < deadline {
        let res = client
            .post(DEVICE_POLL_URL)
            .header("Accept", "application/json")
            .header("Content-Type", "application/json")
            .json(&poll_body)
            .send()
            .map_err(|e| format!("Device poll failed: {e}"))?;

        let status = res.status();
        let body = res.text().map_err(|e| e.to_string())?;

        if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::NOT_FOUND {
            std::thread::sleep(interval);
            continue;
        }

        if !status.is_success() {
            return Err(format!("Device poll error ({status}): {body}"));
        }

        let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        if let Some(code) = v.get("authorization_code").and_then(|x| x.as_str()) {
            auth_code = Some(code.to_string());
            code_verifier = v
                .get("code_verifier")
                .and_then(|x| x.as_str())
                .map(String::from);
            break;
        }

        std::thread::sleep(interval);
    }

    let code = auth_code.ok_or_else(|| "Timed out waiting for approval in the browser.".to_string())?;
    let verifier = code_verifier.unwrap_or_default();

    let mut form = std::collections::HashMap::new();
    form.insert("grant_type", "authorization_code");
    form.insert("client_id", CODEX_OAUTH_CLIENT_ID);
    form.insert("code", code.as_str());
    form.insert("redirect_uri", DEVICE_REDIRECT);
    if !verifier.is_empty() {
        form.insert("code_verifier", verifier.as_str());
    }

    let res = client
        .post(OAUTH_TOKEN_URL)
        .header("Accept", "application/json")
        .form(&form)
        .send()
        .map_err(|e| format!("Token exchange failed: {e}"))?;

    let status = res.status();
    let body = res.text().map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("Token exchange ({status}): {body}"));
    }

    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let access_token = v
        .get("access_token")
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("No access_token: {body}"))?
        .to_string();
    let refresh_token = v
        .get("refresh_token")
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string();
    let expires_in = v
        .get("expires_in")
        .and_then(|x| x.as_u64().or_else(|| x.as_i64().map(|n| n as u64)))
        .unwrap_or(3600);
    let id_token = v
        .get("id_token")
        .and_then(|x| x.as_str())
        .map(String::from);

    let (account_id, plan_type) = metadata_from_tokens(&id_token, &access_token);

    Ok(OAuthTokensOut {
        access_token,
        refresh_token,
        expires_in,
        id_token,
        account_id,
        plan_type,
    })
}