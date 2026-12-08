use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "macos")]
const KEYCHAIN_SERVICE: &str = "Claude Code-credentials";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeDetect {
    pub installed: bool,
    pub binary_path: Option<String>,
    pub install_kind: Option<String>,
    pub version: Option<String>,
    pub credentials_available: bool,
    pub subscription_type: Option<String>,
    pub expires_at: Option<i64>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeOAuthImport {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    pub subscription_type: Option<String>,
    pub label: String,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
}

fn claude_config_dir() -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("CLAUDE_CONFIG_DIR") {
        if !dir.is_empty() {
            return Some(PathBuf::from(dir));
        }
    }
    home_dir().map(|h| h.join(".claude"))
}

fn credentials_file_path() -> Option<PathBuf> {
    claude_config_dir().map(|d| d.join(".credentials.json"))
}

fn file_exists(path: &Path) -> bool {
    path.is_file() || path.is_symlink()
}

fn detect_binary() -> (Option<String>, Option<String>) {
    let Some(home) = home_dir() else {
        return (None, None);
    };

    let native = home.join(".local/bin/claude");
    if file_exists(&native) {
        return (
            Some(native.to_string_lossy().into_owned()),
            Some("native".into()),
        );
    }

    let legacy = home.join(".claude/local/claude");
    if file_exists(&legacy) {
        return (
            Some(legacy.to_string_lossy().into_owned()),
            Some("legacy".into()),
        );
    }

    for candidate in ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"] {
        let p = PathBuf::from(candidate);
        if file_exists(&p) {
            return (Some(candidate.into()), Some("homebrew".into()));
        }
    }

    if let Ok(out) = Command::new("which").arg("claude").output() {
        if out.status.success() {
            let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !path.is_empty() {
                return (Some(path), Some("path".into()));
            }
        }
    }

    (None, None)
}

fn read_claude_version(binary: &str) -> Option<String> {
    let out = Command::new(binary).arg("--version").output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        String::from_utf8_lossy(&out.stderr).trim().to_string().into()
    } else {
        Some(text)
    }
}

#[cfg(target_os = "macos")]
fn read_keychain_credentials() -> Option<String> {
    let out = Command::new("security")
        .args([
            "find-generic-password",
            "-s",
            KEYCHAIN_SERVICE,
            "-w",
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

#[cfg(not(target_os = "macos"))]
fn read_keychain_credentials() -> Option<String> {
    None
}

fn read_credentials_raw() -> Option<String> {
    if let Some(from_keychain) = read_keychain_credentials() {
        return Some(from_keychain);
    }
    let path = credentials_file_path()?;
    std::fs::read_to_string(path).ok()
}

fn parse_oauth_meta(raw: &str) -> Option<(String, String, i64, Option<String>)> {
    let json: serde_json::Value = serde_json::from_str(raw).ok()?;
    let oauth = json.get("claudeAiOauth")?;
    let access = oauth.get("accessToken")?.as_str()?;
    let refresh = oauth
        .get("refreshToken")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let expires_at = oauth
        .get("expiresAt")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let subscription_type = oauth
        .get("subscriptionType")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    Some((
        access.to_string(),
        refresh,
        expires_at,
        subscription_type,
    ))
}

#[tauri::command]
pub fn detect_claude_code() -> ClaudeCodeDetect {
    let (binary_path, install_kind) = detect_binary();
    let version = binary_path
        .as_deref()
        .and_then(read_claude_version);

    let mut credentials_available = false;
    let mut subscription_type = None;
    let mut expires_at = None;

    if let Some(raw) = read_credentials_raw() {
        if let Some((_, _, exp, sub)) = parse_oauth_meta(&raw) {
            credentials_available = true;
            subscription_type = sub;
            expires_at = Some(exp);
        }
    }

    ClaudeCodeDetect {
        installed: binary_path.is_some(),
        binary_path,
        install_kind,
        version,
        credentials_available,
        subscription_type,
        expires_at,
    }
}

#[tauri::command]
pub fn import_claude_code_oauth() -> Result<ClaudeCodeOAuthImport, String> {
    let raw =
        read_credentials_raw().ok_or_else(|| "No Claude Code credentials found.".to_string())?;

    let (access_token, refresh_token, expires_at, subscription_type) =
        parse_oauth_meta(&raw).ok_or_else(|| {
            "Credentials found but claudeAiOauth is missing. Run `claude` and sign in."
                .to_string()
        })?;

    if expires_at > 0 {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        if now_ms > expires_at {
            return Err(
                "Claude Code session expired. Open Claude Code and sign in again.".into(),
            );
        }
    }

    let label = subscription_type
        .as_ref()
        .map(|s| format!("Claude {s} (Claude Code)"))
        .unwrap_or_else(|| "Claude Code".into());

    Ok(ClaudeCodeOAuthImport {
        access_token,
        refresh_token,
        expires_at,
        subscription_type,
        label,
    })
}