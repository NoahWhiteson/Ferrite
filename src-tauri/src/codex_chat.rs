use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};

fn cancel_map() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    static MAP: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();
    MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cancel_flag_for(stream_id: &str) -> Arc<AtomicBool> {
    let mut g = cancel_map().lock().expect("cancel map");
  let flag = g
        .entry(stream_id.to_string())
        .or_insert_with(|| Arc::new(AtomicBool::new(false)))
        .clone();
    flag.store(false, Ordering::Relaxed);
    flag
}

fn clear_cancel_flag(stream_id: &str) {
    if let Ok(mut g) = cancel_map().lock() {
        g.remove(stream_id);
    }
}

struct ClearCancelGuard(String);

impl Drop for ClearCancelGuard {
    fn drop(&mut self) {
        clear_cancel_flag(&self.0);
    }
}

#[tauri::command]
pub fn codex_chat_cancel(stream_id: String) {
    if let Ok(g) = cancel_map().lock() {
        if let Some(flag) = g.get(&stream_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

const CODEX_RESPONSES_URL: &str = "https://chatgpt.com/backend-api/codex/responses";
const CHATGPT_ORIGIN: &str = "https://chatgpt.com";
const ORIGINATOR: &str = "codex_cli_rs";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStreamDelta {
    pub stream_id: String,
    pub delta: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_arguments: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexStreamError {
    pub stream_id: String,
    pub message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexToolCallOut {
    pub id: String,
    pub name: String,
    pub arguments: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexChatResult {
    pub content: String,
    pub tool_calls: Vec<CodexToolCallOut>,
    pub finish_reason: Option<String>,
}

fn truncate(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    format!("{}…", &s[..max])
}

fn event_name(stream_id: &str) -> String {
    format!("codex-stream-{stream_id}")
}

fn parse_sse_events(buffer: &mut String, chunk: &str) -> Vec<(Option<String>, String)> {
    buffer.push_str(chunk);
    let mut events = Vec::new();
    loop {
        let Some(pos) = buffer.find("\n\n") else {
            break;
        };
        let block = buffer[..pos].to_string();
        *buffer = buffer[pos + 2..].to_string();

        let mut event_type: Option<String> = None;
        let mut data_lines: Vec<String> = Vec::new();
        for line in block.lines() {
            if let Some(ev) = line.strip_prefix("event:") {
                event_type = Some(ev.trim().to_string());
            } else if let Some(data) = line.strip_prefix("data:") {
                data_lines.push(data.trim().to_string());
            } else if line.trim() == "data: [DONE]" || line.trim() == "[DONE]" {
                continue;
            }
        }
        if data_lines.is_empty() {
            continue;
        }
        events.push((event_type, data_lines.join("\n")));
    }
    events
}

fn apply_response_event(
    json: &Value,
    content: &mut String,
    tool_args: &mut std::collections::HashMap<String, (String, String, String)>,
) {
    let ty = json.get("type").and_then(|t| t.as_str()).unwrap_or("");
    match ty {
        "response.output_text.delta" => {
            if let Some(delta) = json.get("delta").and_then(|d| d.as_str()) {
                content.push_str(delta);
            }
        }
        "response.function_call_arguments.delta" => {
            let item_id = json
                .get("item_id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let delta = json
                .get("delta")
                .and_then(|d| d.as_str())
                .unwrap_or("");
            if !item_id.is_empty() {
                let entry = tool_args
                    .entry(item_id.clone())
                    .or_insert_with(|| (String::new(), String::new(), String::new()));
                entry.2.push_str(delta);
            }
        }
        "response.output_item.added" => {
            if let Some(item) = json.get("item") {
                let item_type = item.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if item_type == "function_call" {
                    let item_id = item
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let name = item
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let call_id = item
                        .get("call_id")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    if !item_id.is_empty() {
                        tool_args.insert(
                            item_id,
                            (name, call_id, String::new()),
                        );
                    }
                }
            }
        }
        "response.completed" => {
            if let Some(response) = json.get("response") {
                if let Some(output) = response.get("output").and_then(|o| o.as_array()) {
                    for item in output {
                        let item_type = item.get("type").and_then(|t| t.as_str()).unwrap_or("");
                        if item_type != "function_call" {
                            continue;
                        }
                        let item_id = item.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let name = item
                            .get("name")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let call_id = item
                            .get("call_id")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        let arguments = item
                            .get("arguments")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string();
                        if !item_id.is_empty() {
                            tool_args.insert(
                                item_id.to_string(),
                                (name, call_id, arguments),
                            );
                        }
                    }
                }
            }
        }
        _ => {}
    }
}

#[tauri::command]
pub async fn codex_chat_stream(
    app: AppHandle,
    stream_id: String,
    access_token: String,
    account_id: String,
    body: Value,
) -> Result<CodexChatResult, String> {
    let cancel = cancel_flag_for(&stream_id);
    let _cancel_guard = ClearCancelGuard(stream_id.clone());

    let client = reqwest::Client::new();
    let mut req = client
        .post(CODEX_RESPONSES_URL)
        .header(
            "Authorization",
            format!("Bearer {}", access_token.trim()),
        )
        .header("Accept", "text/event-stream")
        .header("Content-Type", "application/json")
        .header("Referer", format!("{CHATGPT_ORIGIN}/"))
        .header("Origin", CHATGPT_ORIGIN)
        .header("originator", ORIGINATOR);

    let acct = account_id.trim();
    if !acct.is_empty() {
        req = req.header("ChatGPT-Account-Id", acct);
    }

    let stream_flag = body
        .get("stream")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);

    let res = req
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let status = res.status();
    let event = event_name(&stream_id);

    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        let message = if body.contains("model_not_in_accessible_catalog")
            || body.contains("model_not_found")
        {
            format!(
                "Model not available on your ChatGPT plan: {}",
                truncate(&body, 240)
            )
        } else if status.as_u16() == 429 && body.contains("insufficient_quota") {
            "ChatGPT plan could not authorize this request. Sign out and sign in again under Settings → Models (subscription scopes were updated), or use an OpenAI API key with credits.".to_string()
        } else {
            format!("Codex backend HTTP {status}: {}", truncate(&body, 320))
        };
        let _ = app.emit(
            &event,
            CodexStreamError {
                stream_id: stream_id.clone(),
                message: message.clone(),
            },
        );
        return Err(message);
    }

    if !stream_flag {
        if cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".to_string());
        }
        let text = res.text().await.unwrap_or_default();
        let json: Value =
            serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {e}"))?;
        let mut content = String::new();
        let mut tool_args: std::collections::HashMap<String, (String, String, String)> =
            std::collections::HashMap::new();
        apply_response_event(
            &serde_json::json!({ "type": "response.completed", "response": json }),
            &mut content,
            &mut tool_args,
        );
        if content.is_empty() {
            if let Some(out) = json.get("output").and_then(|o| o.as_array()) {
                for item in out {
                    let item_type = item.get("type").and_then(|t| t.as_str()).unwrap_or("");
                    if item_type == "message" {
                        if let Some(parts) = item.get("content").and_then(|c| c.as_array()) {
                            for part in parts {
                                if part.get("type").and_then(|t| t.as_str()) == Some("output_text")
                                {
                                    if let Some(t) =
                                        part.get("text").and_then(|x| x.as_str())
                                    {
                                        content.push_str(t);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        let tool_calls: Vec<CodexToolCallOut> = tool_args
            .into_values()
            .filter(|(name, _, _)| !name.is_empty())
            .map(|(name, call_id, arguments)| CodexToolCallOut {
                id: if call_id.is_empty() {
                    format!("call_{}", uuid::Uuid::new_v4())
                } else {
                    call_id
                },
                name,
                arguments,
            })
            .collect();
        return Ok(CodexChatResult {
            content,
            tool_calls,
            finish_reason: Some("stop".to_string()),
        });
    }

    let stream = res.bytes_stream();
    futures_util::pin_mut!(stream);

    let mut buf = String::new();
    let mut content = String::new();
    let mut tool_args: std::collections::HashMap<String, (String, String, String)> =
        std::collections::HashMap::new();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            return Err("Cancelled".to_string());
        }
        let chunk = chunk.map_err(|e| format!("Stream read error: {e}"))?;
        let text = String::from_utf8_lossy(&chunk);
        let events = parse_sse_events(&mut buf, &text);
        for (event_type, data) in events {
            if data == "[DONE]" {
                continue;
            }
            let json: Value = match serde_json::from_str(&data) {
                Ok(v) => v,
                Err(_) => continue,
            };

            let event_ty = json.get("type").and_then(|t| t.as_str()).unwrap_or("");
            let before = content.len();
            apply_response_event(&json, &mut content, &mut tool_args);

            if content.len() > before {
                let delta = content[before..].to_string();
                let _ = app.emit(
                    &event,
                    CodexStreamDelta {
                        stream_id: stream_id.clone(),
                        delta,
                        tool_name: None,
                        tool_arguments: None,
                    },
                );
            }

            if matches!(
                event_ty,
                "response.function_call_arguments.delta" | "response.output_item.added"
            ) {
                for (name, _, args) in tool_args.values() {
                    if name == "write_plan" {
                        let _ = app.emit(
                            &event,
                            CodexStreamDelta {
                                stream_id: stream_id.clone(),
                                delta: String::new(),
                                tool_name: Some(name.clone()),
                                tool_arguments: Some(args.clone()),
                            },
                        );
                        break;
                    }
                }
            }

            if event_type.as_deref() == Some("error") {
                let message = json
                    .get("message")
                    .and_then(|m| m.as_str())
                    .unwrap_or(&data)
                    .to_string();
                let _ = app.emit(
                    &event,
                    CodexStreamError {
                        stream_id: stream_id.clone(),
                        message: message.clone(),
                    },
                );
                return Err(message);
            }
        }
    }

    let tool_calls: Vec<CodexToolCallOut> = tool_args
        .into_values()
        .filter(|(name, _, _)| !name.is_empty())
        .map(|(name, call_id, arguments)| CodexToolCallOut {
            id: if call_id.is_empty() {
                format!("call_{}", uuid::Uuid::new_v4())
            } else {
                call_id
            },
            name,
            arguments,
        })
        .collect();

    let finish_reason = if tool_calls.is_empty() {
        Some("stop".to_string())
    } else {
        Some("tool_calls".to_string())
    };

    Ok(CodexChatResult {
        content,
        tool_calls,
        finish_reason,
    })
}