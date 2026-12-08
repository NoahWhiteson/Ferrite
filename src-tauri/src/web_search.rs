//! Knowah-style web search: POST DuckDuckGo HTML, scrape results.

use std::sync::OnceLock;
use std::time::Duration;

use regex::Regex;
use reqwest::blocking::Client;
use url::Url;

pub const WEB_SEARCH_INSTRUCTIONS: &str = r#"## Web search (active)
Fresh web results are appended below this prompt. Use them for current events, facts, and anything that needs up-to-date or external verification.
- Cite with markdown links: [short label](full URL). Prefer site name or article title as the label.
- Only claim what the snippets support; if results are thin or conflicting, say that plainly and note disagreement.
- Synthesize across snippets — don't copy one snippet verbatim as the whole answer.
- Prefer primary sources (docs, official sites, papers) over SEO fluff when snippets disagree.
- Do not dump a raw source list at the end — the UI already shows sources from your links."#;

const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const DDG_HTML_URL: &str = "https://html.duckduckgo.com/html/";
const DEFAULT_MAX_HITS: usize = 10;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchHit {
    pub title: String,
    pub url: String,
    pub domain: String,
    pub snippet: String,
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

fn decode_html_entities(text: &str) -> String {
    text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
}

fn strip_tags(html: &str) -> String {
    static TAG: OnceLock<Regex> = OnceLock::new();
    let tag = TAG.get_or_init(|| Regex::new(r"<[^>]+>").expect("tag regex"));
    let collapsed = tag.replace_all(html, " ");
    static SPACE: OnceLock<Regex> = OnceLock::new();
    let space = SPACE.get_or_init(|| Regex::new(r"\s+").expect("space regex"));
    decode_html_entities(space.replace_all(collapsed.trim(), " ").trim())
}

fn resolve_ddg_href(href: &str) -> String {
    let absolute = if href.starts_with("http") {
        href.to_string()
    } else {
        format!("https:{href}")
    };
    let Ok(parsed) = Url::parse(&absolute) else {
        return href.to_string();
    };
    if let Some(uddg) = parsed
        .query_pairs()
        .find(|(k, _)| k == "uddg")
        .map(|(_, v)| v.into_owned())
    {
        return urlencoding::decode(&uddg)
            .map(|s| s.into_owned())
            .unwrap_or(absolute);
    }
    absolute
}

/// Same logic as Knowah `parseDdgHtml` — split on `class="result results_links`.
pub fn parse_ddg_html(html: &str, max: usize) -> Vec<SearchHit> {
    static TITLE: OnceLock<Regex> = OnceLock::new();
    static SNIPPET: OnceLock<Regex> = OnceLock::new();
    let title_re = TITLE.get_or_init(|| {
        Regex::new(r#"(?is)class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>"#).unwrap()
    });
    let snippet_re = SNIPPET.get_or_init(|| {
        Regex::new(r#"(?is)class="result__snippet"[^>]*>(.*?)</"#).unwrap()
    });

    let mut hits = Vec::new();
    let lower = html.to_lowercase();
    let marker = r#"class="result results_links"#;
    // Knowah: html.split(/class="result results_links/i).slice(1)
    // `match_indices` are delimiter positions — NOT a preamble part. Do not skip index 0.
    let starts: Vec<usize> = lower.match_indices(marker).map(|(i, _)| i).collect();
    if starts.is_empty() {
        return hits;
    }

    for &start in &starts {
        if hits.len() >= max {
            break;
        }
        let block = &html[start..];
        let Some(caps) = title_re.captures(block) else {
            continue;
        };
        let href = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let title_html = caps.get(2).map(|m| m.as_str()).unwrap_or("");
        let url = resolve_ddg_href(href);
        let title = strip_tags(title_html);
        if !url.starts_with("http") || title.is_empty() {
            continue;
        }
        let snippet = snippet_re
            .captures(block)
            .map(|c| strip_tags(c.get(1).map(|m| m.as_str()).unwrap_or("")))
            .unwrap_or_default();
        let snippet = if snippet.chars().count() > 600 {
            snippet.chars().take(600).collect()
        } else {
            snippet
        };
        hits.push(SearchHit {
            title,
            domain: domain_from_url(&url),
            url,
            snippet,
        });
    }
    hits
}

pub fn format_search_context(hits: &[SearchHit]) -> String {
    if hits.is_empty() {
        return "## Web search results\nNo results returned for this query. Answer from general knowledge and note that live search found nothing.".to_string();
    }
    let body: Vec<String> = hits
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let snip = h.snippet.trim();
            let snip = if snip.is_empty() { "(no snippet)" } else { snip };
            format!(
                "[{}] **{}**\nURL: {}\n{}",
                i + 1,
                h.title,
                h.url,
                snip
            )
        })
        .collect();
    format!("## Web search results\n{}", body.join("\n\n"))
}

pub fn run_web_search_max(query: &str, max_hits: usize) -> Result<Vec<SearchHit>, String> {
    let q: String = query.trim().chars().take(400).collect();
    if q.is_empty() {
        return Ok(vec![]);
    }

    let client = Client::builder()
        .cookie_store(true)
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;

    let _ = client
        .get("https://duckduckgo.com/")
        .header("User-Agent", USER_AGENT)
        .header("Accept", "text/html")
        .send();

    let body = format!("q={}&b=&kl=us-en", urlencoding::encode(&q));
    let res = client
        .post(DDG_HTML_URL)
        .header("User-Agent", USER_AGENT)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "text/html")
        .header("Referer", "https://duckduckgo.com/")
        .body(body)
        .send()
        .map_err(|e| format!("Search request failed: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("Search failed ({})", res.status()));
    }

    let html = res
        .text()
        .map_err(|e| format!("Search body read failed: {e}"))?;
    let hits = parse_ddg_html(&html, max_hits);
    if hits.is_empty() {
        return Err(format!(
            "Search returned no parseable results (html {} bytes, may be bot wall or markup change)",
            html.len()
        ));
    }
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_uddg() {
        let u = resolve_ddg_href("//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpage");
        assert_eq!(u, "https://example.com/page");
    }

    #[test]
    fn parse_two_ddg_blocks() {
        let html = r#"<div>head</div>
        <div class="result results_links_deep">
          <a class="result__a" href="https://example.com/a">Title A</a>
          <a class="result__snippet">Snip A</a>
        </div>
        <div class="result results_links_deep">
          <a class="result__a" href="https://example.com/b">Title B</a>
        </div>"#;
        let hits = parse_ddg_html(html, 10);
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].title, "Title A");
        assert_eq!(hits[1].title, "Title B");
    }
}