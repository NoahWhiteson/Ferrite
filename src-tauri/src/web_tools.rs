use std::net::{IpAddr, Ipv6Addr};
use std::sync::OnceLock;
use std::time::Duration;

use regex::Regex;

use base64::Engine;
use reqwest::blocking::Client;
use reqwest::Url;
use serde::Deserialize;
use serde::Serialize;
use serde_json::Value;

const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BODY_BYTES: usize = 512 * 1024;
const FETCH_TIMEOUT: Duration = Duration::from_secs(20);
const SEARCH_TIMEOUT: Duration = Duration::from_secs(22);

fn http_client(timeout: Duration) -> Result<Client, String> {
    Client::builder()
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::limited(5))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| e.to_string())
}

fn browser_get(client: &Client, url: &str) -> Result<String, String> {
    client
        .get(url)
        .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .map_err(|e| format!("request failed: {e}"))?
        .text()
        .map_err(|e| format!("read failed: {e}"))
}

fn host_is_blocked(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    if h == "localhost" || h.ends_with(".localhost") || h.ends_with(".local") {
        return true;
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        return ip_is_blocked(ip);
    }
    false
}

fn ip_is_blocked(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.octets()[0] == 0
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || is_unique_local(v6)
                || is_ula(v6)
        }
    }
}

fn is_unique_local(ip: Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xfe00) == 0xfc00
}

fn is_ula(ip: Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xfe00) == 0xfc00 || ip.octets()[0] == 0xfd
}

pub fn ensure_public_http_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("url is required".into());
    }
    let parsed = Url::parse(trimmed).map_err(|e| format!("invalid url: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        other => return Err(format!("unsupported scheme: {other} (use http/https)")),
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "url must include a host".to_string())?;
    if host_is_blocked(host) {
        return Err("blocked host (private/local)".into());
    }
    if let Some(port) = parsed.port() {
        if port < 1024 && port != 80 && port != 443 {
            return Err("blocked port".into());
        }
    }
    Ok(parsed)
}

pub(crate) fn html_to_text(html: &str) -> String {
    let mut s = html.to_string();
    for tag in ["script", "style", "noscript"] {
        let re_start = format!("<{tag}");
        while let Some(start) = s.to_ascii_lowercase().find(&re_start) {
            if let Some(end) = s[start..].find(&format!("</{tag}>")) {
                s.replace_range(start..start + end + tag.len() + 3, " ");
            } else {
                break;
            }
        }
    }
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => {
                out.push(ch);
            }
            _ => {}
        }
    }
    let collapsed: String = out
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    html_unescape_basic(&collapsed)
}

pub(crate) fn html_unescape_basic(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

fn clip_text(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let clipped: String = text.chars().take(max_chars).collect();
    format!("{clipped}\n… [truncated]")
}

fn web_fetch_impl(url: String, max_chars: Option<usize>) -> Result<String, String> {
    use crate::omnibox::{NavTarget, resolve_navigation_input};

    if let Ok(NavTarget::Search(q)) = resolve_navigation_input(&url) {
        return web_search_impl(q, Some(8));
    }

    let parsed = ensure_public_http_url(&url)?;
    let max_chars = max_chars.unwrap_or(12_000).clamp(500, 24_000);

    let client = http_client(FETCH_TIMEOUT)?;
    let resp = client
        .get(parsed.clone())
        .send()
        .map_err(|e| format!("request failed: {e}"))?;

    let status = resp.status();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let bytes = resp
        .bytes()
        .map_err(|e| format!("read body failed: {e}"))?;
    let truncated = bytes.len() > MAX_BODY_BYTES;
    let slice = if truncated {
        &bytes[..MAX_BODY_BYTES]
    } else {
        &bytes
    };

    let body = String::from_utf8_lossy(slice);
    let text = if content_type.contains("html") || body.trim_start().starts_with("<!") {
        html_to_text(&body)
    } else {
        body.into_owned()
    };

    let mut summary = format!("URL: {}\nStatus: {}\n\n{}", parsed, status, clip_text(&text, max_chars));
    if truncated {
        summary.push_str("\n\n[body truncated at 512KB]");
    }
    Ok(summary)
}

#[tauri::command]
pub async fn web_fetch(url: String, max_chars: Option<usize>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || web_fetch_impl(url, max_chars))
        .await
        .map_err(|e| format!("web_fetch task failed: {e}"))?
}

#[derive(Clone, Debug)]
pub(crate) struct SearchHit {
    pub(crate) title: String,
    pub(crate) url: String,
    pub(crate) snippet: String,
}

pub(crate) fn is_bot_wall(html: &str) -> bool {
    let lower = html.to_ascii_lowercase();
    lower.contains("captcha")
        || lower.contains("bot detection")
        || lower.contains("challenge-platform")
        || lower.contains("unusual traffic")
        || lower.contains("enable javascript")
        || lower.contains("verifying your browser")
        || lower.contains("automated queries")
}

fn query_terms(query: &str) -> Vec<String> {
    let mut terms = Vec::new();
    for raw in query.split_whitespace() {
        let t = raw
            .trim_matches(|c: char| c == '"' || c == '\'' || c == ',' || c == '.')
            .to_ascii_lowercase();
        if t.len() >= 2 {
            terms.push(t);
        }
    }
    terms
}

fn hit_blob(h: &SearchHit) -> String {
    format!("{} {} {}", h.title, h.url, h.snippet).to_ascii_lowercase()
}

fn relevance_filter(hits: Vec<SearchHit>, query: &str) -> Option<Vec<SearchHit>> {
    if hits.is_empty() {
        return None;
    }
    let terms = query_terms(query);
    if terms.is_empty() {
        return Some(hits);
    }
    let strict: Vec<SearchHit> = hits
        .iter()
        .filter(|h| {
            let blob = hit_blob(h);
            terms.iter().all(|t| blob.contains(t))
        })
        .cloned()
        .collect();
    if !strict.is_empty() {
        return Some(strict);
    }
  // Provider-ranked hits; avoid emptying good DDG/Bing rows over strict token matching.
    Some(hits)
}

fn decode_bing_redirect_url(href: &str) -> String {
    let href = html_unescape_basic(href);
    if let Some(u_pos) = href.find("&u=") {
        let rest = &href[u_pos + 3..];
        let end = rest.find('&').unwrap_or(rest.len());
        if let Some(target) = decode_bing_u_param(&rest[..end]) {
            return target;
        }
    }
    if let Some(u_pos) = href.find("?u=") {
        let rest = &href[u_pos + 3..];
        let end = rest.find('&').unwrap_or(rest.len());
        if let Some(target) = decode_bing_u_param(&rest[..end]) {
            return target;
        }
    }
    href
}

fn decode_bing_u_param(param: &str) -> Option<String> {
    let param = param.trim();
    let b64 = if param.starts_with("a1") {
        &param[2..]
    } else {
        param
    };
    let padded = match b64.len() % 4 {
        0 => b64.to_string(),
        n => format!("{}{}", b64, "=".repeat(4 - n)),
    };
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(padded.as_bytes())
        .ok()?;
    String::from_utf8(decoded).ok()
}

#[derive(Debug, Deserialize)]
struct BraveApiResult {
    #[serde(default)]
    title: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    description: String,
}

#[derive(Debug, Deserialize)]
struct BraveApiWeb {
    #[serde(default)]
    results: Vec<BraveApiResult>,
}

#[derive(Debug, Deserialize)]
struct BraveApiResponse {
    web: Option<BraveApiWeb>,
}

fn wiki_user_agent() -> &'static str {
    "Ferrite/0.1.0 (desktop app; https://github.com/NoahWhiteson/Ferrite)"
}

fn search_wikipedia(client: &Client, query: &str, max: usize) -> Option<Vec<SearchHit>> {
    let limit = max.clamp(3, 10).to_string();
    let resp = client
        .get("https://en.wikipedia.org/w/api.php")
        .header("User-Agent", wiki_user_agent())
        .header("Accept", "application/json")
        .query(&[
            ("action", "query"),
            ("list", "search"),
            ("srsearch", query),
            ("srlimit", limit.as_str()),
            ("format", "json"),
            ("origin", "*"),
        ])
        .send()
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.json().ok()?;
    let items = json
        .pointer("/query/search")
        .and_then(|v| v.as_array())?;
    let mut hits = Vec::new();
    for item in items {
        let title = item.get("title").and_then(|v| v.as_str()).unwrap_or("");
        if title.is_empty() {
            continue;
        }
        let snippet_raw = item.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
        let snippet = html_to_text(snippet_raw);
        let url = format!(
            "https://en.wikipedia.org/wiki/{}",
            title.replace(' ', "_")
        );
        hits.push(SearchHit {
            title: title.to_string(),
            url,
            snippet,
        });
        if hits.len() >= max {
            break;
        }
    }
    if hits.is_empty() {
        None
    } else {
        Some(hits)
    }
}

fn search_brave_api(client: &Client, query: &str, max: usize) -> Option<Vec<SearchHit>> {
    let key = std::env::var("BRAVE_SEARCH_API_KEY")
        .ok()
        .filter(|k| !k.trim().is_empty())?;
    let count = max.clamp(3, 20);
    let resp = client
        .get("https://api.search.brave.com/res/v1/web/search")
        .header("X-Subscription-Token", key.trim())
        .header("Accept", "application/json")
        .query(&[("q", query), ("count", &count.to_string())])
        .send()
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: BraveApiResponse = resp.json().ok()?;
    let web = json.web?;
    let hits: Vec<SearchHit> = web
        .results
        .into_iter()
        .filter(|r| !r.url.is_empty() && !r.title.is_empty())
        .map(|r| SearchHit {
            title: r.title,
            url: r.url,
            snippet: r.description,
        })
        .collect();
    if hits.is_empty() {
        None
    } else {
        Some(hits)
    }
}

fn dedupe_hits(hits: Vec<SearchHit>) -> Vec<SearchHit> {
    let mut out = Vec::new();
    for h in hits {
        let key = h.url.to_ascii_lowercase();
        if out.iter().any(|x: &SearchHit| x.url.to_ascii_lowercase() == key) {
            continue;
        }
        out.push(h);
    }
    out
}

fn domain_from_url(url: &str) -> String {
    Url::parse(url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h.strip_prefix("www.").unwrap_or(h).to_string())
        })
        .unwrap_or_else(|| url.to_string())
}

fn to_public_hits(hits: Vec<SearchHit>) -> Vec<crate::web_search::SearchHit> {
    hits.into_iter()
        .map(|h| crate::web_search::SearchHit {
            domain: domain_from_url(&h.url),
            title: h.title,
            url: h.url,
            snippet: h.snippet,
        })
        .collect()
}

fn normalize_search_query(raw: &str) -> String {
    let mut q = raw.trim().to_string();
    if q.is_empty() {
        return q;
    }
    let lower = q.to_ascii_lowercase();
    const PREFIXES: &[&str] = &[
        "who is ",
        "who's ",
        "what is ",
        "what's ",
        "when is ",
        "where is ",
        "why is ",
        "how is ",
        "tell me about ",
        "look up ",
        "search for ",
    ];
    for p in PREFIXES {
        if lower.starts_with(p) {
            q = q[p.len()..].trim().to_string();
            break;
        }
    }
    let lower = q.to_ascii_lowercase();
    for suffix in [" who is", " what is", " who's", " what's"] {
        if let Some(idx) = lower.rfind(suffix) {
            if idx > 0 {
                q = q[..idx].trim().to_string();
                break;
            }
        }
    }
    q = q.trim_end_matches(|c: char| c == '?' || c == '!' || c == '.').trim().to_string();
    if q.chars().count() > 400 {
        q = q.chars().take(400).collect();
    }
    if q.is_empty() {
        raw.trim().chars().take(400).collect()
    } else {
        q
    }
}

fn hits_match_query(hits: &[crate::web_search::SearchHit], query: &str) -> bool {
    let terms = query_terms(query);
    if terms.is_empty() {
        return true;
    }
    let blob = hits
        .iter()
        .map(|h| format!("{} {} {}", h.title, h.url, h.snippet).to_ascii_lowercase())
        .collect::<Vec<_>>()
        .join("\n");
    if terms.len() >= 2 {
        for t in &terms {
            if t.len() >= 3 && !blob.contains(t.as_str()) {
                return false;
            }
        }
        return true;
    }
    blob.contains(terms[0].as_str())
}

/// Brave API → Bing HTML → DuckDuckGo HTML POST → Wikipedia API.
pub fn collect_search_hits(query: &str, max_results: usize) -> Result<Vec<crate::web_search::SearchHit>, String> {
    let q = normalize_search_query(query);
    if q.is_empty() {
        return Ok(vec![]);
    }
    let max = max_results.clamp(1, 12);
    let client = http_client(SEARCH_TIMEOUT)?;
    let mut errors: Vec<String> = Vec::new();

    if let Some(hits) = search_brave_api(&client, &q, max) {
        let hits = limit_wikipedia(dedupe_hits(hits), max);
        return Ok(to_public_hits(hits));
    }

    if let Some(hits) = search_bing(&client, &q, max) {
        let public = to_public_hits(hits);
        if hits_match_query(&public, &q) {
            return Ok(public);
        }
        errors.push("bing: weak relevance".into());
    } else {
        errors.push("bing: no parseable results".into());
    }

    match crate::web_search::run_web_search_max(&q, max) {
        Ok(hits) => return Ok(hits),
        Err(e) => errors.push(format!("duckduckgo: {e}")),
    }

    if let Some(hits) = search_wikipedia(&client, &q, max) {
        return Ok(to_public_hits(hits));
    }
    errors.push("wikipedia: no hits".into());

    Err(if errors.is_empty() {
        "search returned no results".into()
    } else {
        errors.join("; ")
    })
}

fn limit_wikipedia(hits: Vec<SearchHit>, max: usize) -> Vec<SearchHit> {
    let all_wiki = hits
        .iter()
        .all(|h| h.url.to_ascii_lowercase().contains("wikipedia.org"));
    let wiki_cap = if all_wiki { max } else { 1 };
    let mut wiki = 0usize;
    let mut out = Vec::new();
    for h in hits {
        let is_wiki = h.url.to_ascii_lowercase().contains("wikipedia.org");
        if is_wiki {
            if wiki >= wiki_cap {
                continue;
            }
            wiki += 1;
        }
        out.push(h);
        if out.len() >= max {
            break;
        }
    }
    out
}

fn safe_html_window<'a>(html: &'a str, start: usize, max_bytes: usize) -> Option<&'a str> {
    let start = html.floor_char_boundary(start);
    let end = html.floor_char_boundary((start + max_bytes).min(html.len()));
    html.get(start..end)
}

fn search_bing(client: &Client, query: &str, max: usize) -> Option<Vec<SearchHit>> {
    static B_ALGO: OnceLock<Regex> = OnceLock::new();
    let algo_re = B_ALGO.get_or_init(|| Regex::new(r#"(?i)class="b_algo""#).unwrap());

    let url = format!(
        "https://www.bing.com/search?q={}&setlang=en-US",
        percent_encode_query(query),
    );
    let html = browser_get(client, &url).ok()?;
    if is_bot_wall(&html) {
        return None;
    }
    let mut hits = Vec::new();
    for m in algo_re.find_iter(&html) {
        if hits.len() >= max * 3 {
            break;
        }
        let pos = m.start();
        let Some(slice) = safe_html_window(&html, pos, 9000) else {
            continue;
        };
        let slice_lc = slice.to_ascii_lowercase();
        let Some(h2_pos) = slice_lc.find("<h2><a") else {
            continue;
        };
        let Some(link) = slice.get(h2_pos..) else {
            continue;
        };
        let Some(href_off) = link.find("href=\"") else {
            continue;
        };
        let href_start = href_off + 6;
        let Some(href_slice) = link.get(href_start..) else {
            continue;
        };
        let Some(href_end) = href_slice.find('"') else {
            continue;
        };
        let Some(raw_href) = href_slice.get(..href_end) else {
            continue;
        };
        let resolved = decode_bing_redirect_url(raw_href.trim());
        let Some(gt_off) = href_slice.find('>') else {
            continue;
        };
        let Some(title_html) = href_slice.get(gt_off + 1..) else {
            continue;
        };
        let Some(lt) = title_html.find("</a>") else {
            continue;
        };
        let Some(title_src) = title_html.get(..lt) else {
            continue;
        };
        let title = html_to_text(title_src);
        let mut snippet = String::new();
        if let Some(cap) = slice.find("class=\"b_lineclamp") {
            if let Some(tail) = slice.get(cap..) {
                if let Some(end_p) = tail.find("</p>") {
                    snippet = html_to_text(tail.get(..end_p).unwrap_or(tail));
                }
            }
        }
        if resolved.starts_with("http") && title.len() > 2 {
            hits.push(SearchHit {
                title,
                url: resolved,
                snippet,
            });
        }
    }
    relevance_filter(hits, query)
}

fn format_search_results(query: &str, provider: &str, hits: &[SearchHit]) -> String {
    let mut lines = vec![
        format!("Query: {}", query.trim()),
        format!("Provider: {provider}"),
        String::new(),
    ];
    for (n, h) in hits.iter().enumerate() {
        lines.push(format!("{}. {} — {}", n + 1, h.title, h.url));
        if !h.snippet.is_empty() {
            let snip = clip_text(&h.snippet, 280);
            lines.push(format!("   {snip}"));
        }
    }
    lines.push(
        "\nUse web_fetch on the best links above for full page text.".to_string(),
    );
    lines.join("\n")
}

pub(crate) fn percent_encode_query(q: &str) -> String {
    let mut out = String::new();
    for b in q.trim().bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[derive(Serialize)]
pub struct SearchHitDto {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

fn web_search_impl(query: String, max_results: Option<usize>) -> Result<String, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("query is required".into());
    }
    let max_results = max_results.unwrap_or(8).clamp(3, 12);
    let hits = collect_search_hits(q, max_results)?;
    Ok(format!(
        "Query: {q}\nProvider: multi (Brave/Bing/DuckDuckGo/Wikipedia)\n\n{}",
        crate::web_search::format_search_context(&hits)
    ))
}

#[tauri::command]
pub async fn web_search(query: String, max_results: Option<usize>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || web_search_impl(query, max_results))
        .await
        .map_err(|e| format!("web_search task failed: {e}"))?
}

#[tauri::command]
pub async fn web_search_hits(
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchHitDto>, String> {
    let max = max_results.unwrap_or(10).clamp(1, 12);
    tauri::async_runtime::spawn_blocking(move || {
        let hits = collect_search_hits(&query, max)?;
        Ok(hits
            .into_iter()
            .map(|h| SearchHitDto {
                title: h.title,
                url: h.url,
                snippet: h.snippet,
            })
            .collect())
    })
    .await
    .map_err(|e| format!("web_search_hits task failed: {e}"))?
}

#[cfg(test)]
mod search_tests {
    use super::*;

    #[test]
    fn normalize_strips_who_is() {
        assert_eq!(
            normalize_search_query("who is David Whiteson?"),
            "David Whiteson"
        );
        assert_eq!(
            normalize_search_query("David Whiteson who is"),
            "David Whiteson"
        );
    }

    #[test]
    #[ignore = "hits live web (run: cargo test live_collect -- --ignored --nocapture)"]
    fn live_collect_search_hits_returns_results() {
        let hits =
            collect_search_hits("Rust programming language", 5).expect("collect_search_hits");
        assert!(
            !hits.is_empty(),
            "expected at least one hit from Bing/Wikipedia/DDG"
        );
        assert!(
            hits[0].url.starts_with("http"),
            "bad url: {}",
            hits[0].url
        );
        eprintln!(
            "live search sample: {} — {}",
            hits[0].title,
            hits[0].url
        );
    }

    #[test]
    #[ignore = "hits live web"]
    fn live_david_whiteson_query() {
        for q in ["David Whiteson who is", "David Whiteson"] {
            let hits = collect_search_hits(q, 6).unwrap_or_else(|e| panic!("{q}: {e}"));
            assert!(
                hits_match_query(&hits, "David Whiteson"),
                "{q}: {:?}",
                hits.iter().map(|h| &h.title).collect::<Vec<_>>()
            );
        }
    }
}