use serde::Serialize;

use crate::codex_usage::resolve_auth;

/// Match a recent Codex CLI release so the catalog includes current slugs.
const CODEX_CLIENT_VERSION: &str = "0.169.0";
const MODELS_URL: &str = "https://chatgpt.com/backend-api/codex/models";
const CHATGPT_ORIGIN: &str = "https://chatgpt.com";
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexCatalogModel {
    pub slug: String,
    pub display_name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexModelsSnapshot {
    pub client_version: String,
    pub models: Vec<CodexCatalogModel>,
}

fn truncate(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    format!("{}…", &s[..max])
}

#[tauri::command]
pub async fn fetch_codex_models(
    access_token: Option<String>,
    account_id: Option<String>,
) -> Result<CodexModelsSnapshot, String> {
    let auth = resolve_auth(access_token, account_id)?;

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(12))
        .timeout(std::time::Duration::from_secs(25))
        .user_agent(format!("codex_cli_rs/{CODEX_CLIENT_VERSION}"))
        .build()
        .map_err(|e| e.to_string())?;

    let url = format!("{MODELS_URL}?client_version={CODEX_CLIENT_VERSION}");

    let mut req = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", auth.access_token))
        .header("Accept", "application/json")
        .header("Referer", format!("{CHATGPT_ORIGIN}/"))
        .header("Origin", CHATGPT_ORIGIN)
        .header("originator", "codex_cli_rs");

    if !auth.account_id.is_empty() {
        req = req.header("ChatGPT-Account-Id", &auth.account_id);
    }

    let res = req
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let status = res.status();
    let body = res.text().await.map_err(|e| e.to_string())?;

    if !status.is_success() {
        return Err(format!(
            "Codex models HTTP {status}: {}",
            truncate(&body, 280)
        ));
    }

    let json: serde_json::Value =
        serde_json::from_str(&body).map_err(|e| format!("Invalid models JSON: {e}"))?;

    let models_val = json
        .get("models")
        .and_then(|m| m.as_array())
        .ok_or_else(|| "Models response missing models array".to_string())?;

    let mut models: Vec<CodexCatalogModel> = Vec::new();

    for entry in models_val {
        let slug = entry
            .get("slug")
            .and_then(|s| s.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if slug.is_empty() {
            continue;
        }

        let supported = entry
            .get("supported_in_api")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        if !supported {
            continue;
        }

        let visibility = entry
            .get("visibility")
            .and_then(|v| v.as_str())
            .unwrap_or("list");
        if visibility == "hide" {
            continue;
        }

        let display_name = entry
            .get("display_name")
            .and_then(|v| v.as_str())
            .or_else(|| entry.get("name").and_then(|v| v.as_str()))
            .unwrap_or(&slug)
            .to_string();

        models.push(CodexCatalogModel {
            slug,
            display_name,
        });
    }

    if models.is_empty() {
        return Err("Codex models catalog was empty".to_string());
    }

    Ok(CodexModelsSnapshot {
        client_version: CODEX_CLIENT_VERSION.to_string(),
        models,
    })
}