use reqwest::Url;

/// Default search engine results URL (browser omnibox model).
pub fn duckduckgo_search_url(query: &str) -> String {
    format!(
        "https://duckduckgo.com/?q={}",
        crate::web_tools::percent_encode_query(query)
    )
}

/// Static HTML SERP (agent scrape target — same query, no JS shell).
pub fn duckduckgo_lite_url(query: &str) -> String {
    format!(
        "https://lite.duckduckgo.com/lite/?q={}",
        crate::web_tools::percent_encode_query(query)
    )
}

#[derive(Debug, Clone)]
pub enum NavTarget {
    Http(Url),
    Search(String),
}

pub fn resolve_navigation_input(raw: &str) -> Result<NavTarget, String> {
    let s = raw.trim();
    if s.is_empty() {
        return Err("url is required".into());
    }

    if let Some(q) = duckduckgo_query_from_results_url(s) {
        return Ok(NavTarget::Search(q));
    }

    if let Ok(parsed) = Url::parse(s) {
        let scheme = parsed.scheme().to_ascii_lowercase();
        if matches!(scheme.as_str(), "javascript" | "data" | "file") {
            return Err(format!("blocked scheme: {scheme}"));
        }
        if matches!(scheme.as_str(), "http" | "https") {
            if let Some(q) = query_from_known_search_host(&parsed) {
                return Ok(NavTarget::Search(q));
            }
            return Ok(NavTarget::Http(parsed));
        }
        return Err(format!("unsupported scheme: {scheme}"));
    }

    if looks_like_navigable_url(s) {
        let with_scheme = normalize_https(s);
        let parsed = Url::parse(&with_scheme).map_err(|e| format!("invalid url: {e}"))?;
        return Ok(NavTarget::Http(parsed));
    }

    Ok(NavTarget::Search(s.to_string()))
}

fn duckduckgo_query_from_results_url(raw: &str) -> Option<String> {
    let Ok(url) = Url::parse(raw) else {
        return None;
    };
    query_from_known_search_host(&url)
}

fn query_from_known_search_host(url: &Url) -> Option<String> {
    let host = url.host_str()?.to_ascii_lowercase();
    if !host.contains("duckduckgo.com") {
        return None;
    }
    let q = url
        .query_pairs()
        .find(|(k, _)| k == "q" || k == "qry")
        .map(|(_, v)| v.into_owned())?;
    let q = q.trim();
    if q.is_empty() {
        None
    } else {
        Some(q.to_string())
    }
}

fn looks_like_navigable_url(s: &str) -> bool {
    if s.contains(' ') {
        return false;
    }
    if s.starts_with("localhost") || s.starts_with("127.0.0.1") {
        return true;
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("www.") {
        return true;
    }
    let Some(dot) = s.find('.') else {
        return false;
    };
    let after = &s[dot + 1..];
  // example.com or example.com/path
    after
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_alphabetic())
}

fn normalize_https(s: &str) -> String {
    if s.contains("://") {
        s.to_string()
    } else {
        format!("https://{s}")
    }
}