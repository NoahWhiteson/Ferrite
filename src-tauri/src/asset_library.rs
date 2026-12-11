use std::time::Duration;
use url::Url;

fn library_url(base: &str, path: &str) -> Result<Url, String> {
    let url = Url::parse(base).map_err(|_| "Invalid asset library URL.")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !matches!(url.host_str(), Some(_))
        || (url.scheme() != "https" && !(url.scheme() == "http" && loopback))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use an HTTPS asset library origin or a local loopback URL.".into());
    }
    url.join(path)
        .map_err(|_| "Invalid asset library endpoint.".into())
}

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize the asset library connection.".into())
}

pub async fn available_mcp_url(base: &str) -> Option<Url> {
    let mut probe = library_url(base, "/api/assets").ok()?;
    probe.query_pairs_mut().append_pair("limit", "1");
    let response = client(Duration::from_millis(900))
        .ok()?
        .head(probe)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    library_url(base, "/mcp").ok()
}

#[tauri::command]
pub async fn asset_library_search(
    base: String,
    query: String,
    orientation: Option<String>,
    limit: u8,
) -> Result<String, String> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 160 || !(1..=24).contains(&limit) {
        return Err("Use a query of 1–160 characters and a limit of 1–24.".into());
    }
    let mut endpoint = library_url(&base, "/api/assets")?;
    endpoint
        .query_pairs_mut()
        .append_pair("q", query)
        .append_pair("limit", &limit.to_string());
    if let Some(orientation) = orientation {
        if !matches!(orientation.as_str(), "landscape" | "portrait" | "square") {
            return Err("Invalid image orientation.".into());
        }
        endpoint
            .query_pairs_mut()
            .append_pair("orientation", &orientation);
    }
    let mut response = client(Duration::from_secs(8))?
        .get(endpoint)
        .send()
        .await
        .map_err(|_| {
            "Could not reach the asset library. Check that its server is running.".to_string()
        })?;
    if !response.status().is_success() {
        return Err(format!(
            "The asset library returned HTTP {}.",
            response.status().as_u16()
        ));
    }
    const MAX_BYTES: usize = 128 * 1024;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the asset library response.")?
    {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("The asset library response exceeded its size limit.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let result: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| "The asset library returned invalid JSON.")?;
    if !result["results"].is_array() || !result["total"].is_u64() {
        return Err("The asset library returned an unexpected response.".into());
    }
    Ok(result.to_string())
}
