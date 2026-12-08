use std::path::PathBuf;

use crate::openai_device::OAuthTokensOut;

#[derive(Debug)]
pub struct CodexFileTokens {
    pub access_token: String,
    pub account_id: Option<String>,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
}

pub fn codex_auth_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Ok(dir) = std::env::var("CODEX_HOME") {
        if !dir.is_empty() {
            paths.push(PathBuf::from(dir).join("auth.json"));
        }
    }
    if let Some(home) = home_dir() {
        paths.push(home.join(".codex").join("auth.json"));
    }
    paths
}

#[tauri::command]
pub fn import_codex_cli_auth() -> Result<OAuthTokensOut, String> {
    let file = load_codex_file_tokens().ok_or_else(|| {
        "No Codex CLI login found. Sign in with ChatGPT in Ferrite instead.".to_string()
    })?;
    Ok(OAuthTokensOut {
        access_token: file.access_token.clone(),
        refresh_token: String::new(),
        expires_in: 3600,
        id_token: None,
        account_id: file.account_id.clone(),
        plan_type: None,
    })
}

pub fn load_codex_file_tokens() -> Option<CodexFileTokens> {
    for path in codex_auth_paths() {
        let Ok(raw) = std::fs::read_to_string(&path) else {
            continue;
        };
        let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
        let mode = v.get("auth_mode").and_then(|m| m.as_str()).unwrap_or("");
        if mode != "chatgpt" {
            continue;
        }
        let tokens = v.get("tokens")?;
        let access = tokens
            .get("access_token")
            .and_then(|t| t.as_str())
            .filter(|s| !s.is_empty())?;
        let account_id = tokens
            .get("account_id")
            .and_then(|t| t.as_str())
            .map(String::from)
            .filter(|s| !s.is_empty());
        return Some(CodexFileTokens {
            access_token: access.to_string(),
            account_id,
        });
    }
    None
}