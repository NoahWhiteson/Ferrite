const SYSTEM_ONE_URL: &str = "https://api.typesafe.ai/v1/systemone";

#[tauri::command]
pub async fn typesafe_system_one(api_key: String, body: String) -> Result<String, String> {
    let key = api_key.trim();
    if key.len() < 8 {
        return Err("API key too short".into());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let res = client
        .post(SYSTEM_ONE_URL)
        .header("Authorization", format!("Bearer {key}"))
        .header("Content-Type", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("TypeSafe request failed: {e}"))?;

    let status = res.status();
    let text = res
        .text()
        .await
        .map_err(|e| format!("TypeSafe read body: {e}"))?;

    if !status.is_success() {
        let snippet: String = text.chars().take(400).collect();
        return Err(format!("TypeSafe {}: {snippet}", status.as_u16()));
    }

    Ok(text)
}