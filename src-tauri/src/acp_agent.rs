use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
        Arc, LazyLock, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::projects::resolve_path_string;

const SETUP_TIMEOUT: Duration = Duration::from_secs(30);
const TURN_TIMEOUT: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
struct RunControl {
    cancelled: AtomicBool,
    answers: Mutex<HashMap<String, Sender<bool>>>,
}

static RUNS: LazyLock<Mutex<HashMap<String, Arc<RunControl>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn cursor_cli() -> Option<PathBuf> {
    let names = if cfg!(windows) {
        ["cursor-agent.exe", "cursor-agent.cmd"]
    } else {
        ["cursor-agent", "agent"]
    };
    let local = resolve_path_string("~/.local/bin");
    let cursor_bin = resolve_path_string("~/.cursor/bin");
    let path = std::env::var_os("PATH").unwrap_or_default();
    for dir in [&local, &cursor_bin]
        .into_iter()
        .cloned()
        .chain(std::env::split_paths(&path).filter(|p| p.is_absolute()))
    {
        for name in names {
            // An unrelated CLI can also be named "agent".
            if name == "agent" && dir != local && dir != cursor_bin {
                continue;
            }
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum AgentProvider {
    Cursor,
    OpenCode,
}

impl AgentProvider {
    fn label(self) -> &'static str {
        match self {
            Self::Cursor => "Cursor",
            Self::OpenCode => "OpenCode",
        }
    }

    fn auth_method(self) -> &'static str {
        match self {
            Self::Cursor => "cursor_login",
            Self::OpenCode => "opencode-login",
        }
    }

    fn executable(self) -> Option<PathBuf> {
        match self {
            Self::Cursor => cursor_cli(),
            Self::OpenCode => {
                let path = std::env::var_os("PATH").unwrap_or_default();
                let filename = if cfg!(windows) {
                    "opencode.exe"
                } else {
                    "opencode"
                };
                [
                    "~/.opencode/bin",
                    "~/.local/bin",
                    "/opt/homebrew/bin",
                    "/usr/local/bin",
                ]
                .into_iter()
                .map(resolve_path_string)
                .chain(std::env::split_paths(&path).filter(|dir| dir.is_absolute()))
                .map(|dir| dir.join(filename))
                .find(|path| path.is_file())
            }
        }
    }
}

fn setup_dir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(name);
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentModel {
    id: String,
    name: String,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum AgentConnection {
    Missing,
    SignedOut,
    NoModels,
    Connected { models: Vec<AgentModel> },
}

#[derive(Clone, Copy)]
enum ModelSource<'a> {
    Config(&'a str),
    Legacy,
}

fn models_from_session(session: &Value) -> Option<(ModelSource<'_>, &str, Vec<AgentModel>)> {
    if let Some(config) = session
        .get("configOptions")
        .and_then(Value::as_array)
        .and_then(|options| {
            options
                .iter()
                .find(|config| config["category"] == "model" || config["id"] == "model")
        })
    {
        if let (Some(id), Some(current), Some(options)) = (
            config["id"].as_str(),
            config["currentValue"].as_str(),
            config["options"].as_array(),
        ) {
            let models = options
                .iter()
                .flat_map(|option| {
                    option["options"]
                        .as_array()
                        .map_or_else(|| vec![option], |group| group.iter().collect())
                })
                .filter_map(|option| {
                    let id = option["value"].as_str()?;
                    let name = option["name"].as_str().unwrap_or(id);
                    Some(AgentModel {
                        id: id.into(),
                        name: name.into(),
                    })
                })
                .collect::<Vec<_>>();
            if !models.is_empty() {
                return Some((ModelSource::Config(id), current, models));
            }
        }
    }
    let catalog = &session["models"];
    let current = catalog["currentModelId"].as_str()?;
    let models = catalog["availableModels"]
        .as_array()?
        .iter()
        .filter_map(|model| {
            let id = model["modelId"].as_str()?;
            let name = model["name"].as_str().unwrap_or(id);
            Some(AgentModel {
                id: id.into(),
                name: name.into(),
            })
        })
        .collect();
    Some((ModelSource::Legacy, current, models))
}

struct Process(Child);

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Acp {
    _process: Process,
    stdin: ChildStdin,
    messages: Receiver<Value>,
    next_id: u32,
}

impl Acp {
    fn start(cli: &Path, cwd: &Path) -> Result<Self, String> {
        let mut process = Process(
            Command::new(cli)
                .arg("acp")
                .current_dir(cwd)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|error| format!("Could not start the agent: {error}"))?,
        );
        let stdin = process
            .0
            .stdin
            .take()
            .ok_or("Agent stdin is unavailable.")?;
        let stdout = process
            .0
            .stdout
            .take()
            .ok_or("Agent stdout is unavailable.")?;
        let (sender, messages) = mpsc::sync_channel(128);
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Ok(message) = serde_json::from_str(&line) {
                    if sender.send(message).is_err() {
                        break;
                    }
                }
            }
        });
        Ok(Self {
            _process: process,
            stdin,
            messages,
            next_id: 0,
        })
    }

    fn send(&mut self, message: Value) -> Result<(), String> {
        serde_json::to_writer(&mut self.stdin, &message).map_err(|e| e.to_string())?;
        self.stdin
            .write_all(b"\n")
            .and_then(|_| self.stdin.flush())
            .map_err(|e| e.to_string())
    }

    fn begin(&mut self, method: &str, params: Value) -> Result<u32, String> {
        self.next_id += 1;
        let id = self.next_id;
        self.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))?;
        Ok(id)
    }

    fn reply(&mut self, id: &Value, result: Value) -> Result<(), String> {
        self.send(json!({"jsonrpc": "2.0", "id": id, "result": result}))
    }

    fn wait(
        &mut self,
        id: u32,
        timeout: Duration,
        control: &RunControl,
        mut event: impl FnMut(&mut Self, Value) -> Result<(), String>,
    ) -> Result<Value, String> {
        let deadline = Instant::now() + timeout;
        loop {
            if control.cancelled.load(Ordering::Relaxed) {
                return Err("Agent request stopped.".into());
            }
            if Instant::now() >= deadline {
                return Err("The agent timed out.".into());
            }
            match self.messages.recv_timeout(Duration::from_millis(100)) {
                Ok(message) if message["method"].is_null() && message["id"] == id => {
                    if let Some(error) = message.get("error") {
                        let detail = error["data"]["message"]
                            .as_str()
                            .or(error["message"].as_str());
                        return Err(detail
                            .unwrap_or("The agent returned a protocol error.")
                            .into());
                    }
                    return Ok(message.get("result").cloned().unwrap_or(Value::Null));
                }
                Ok(message) => event(self, message)?,
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    return Err(
                        "The agent exited before replying. Check that its CLI is up to date."
                            .into(),
                    )
                }
            }
        }
    }

    fn setup_request(
        &mut self,
        method: &str,
        params: Value,
        control: &RunControl,
    ) -> Result<Value, String> {
        let id = self.begin(method, params)?;
        self.wait(id, SETUP_TIMEOUT, control, unsupported_request)
    }

    fn session(
        &mut self,
        cwd: &Path,
        provider: AgentProvider,
        asset_mcp: Option<&url::Url>,
        control: &RunControl,
    ) -> Result<Value, String> {
        let init = self.setup_request("initialize", json!({
            "protocolVersion":1,
            "clientCapabilities":{},
            "clientInfo":{"name":"ferrite","title":"Ferrite","version":env!("CARGO_PKG_VERSION")}
        }), control)?;
        if init["protocolVersion"] != 1 {
            return Err("This agent version does not support ACP v1.".into());
        }
        let method_id = provider.auth_method();
        if init["authMethods"]
            .as_array()
            .is_some_and(|methods| methods.iter().any(|method| method["id"] == method_id))
        {
            self.setup_request("authenticate", json!({"methodId":method_id}), control)?;
        }
        let mut servers = Vec::new();
        if init["agentCapabilities"]["mcpCapabilities"]["http"] == true {
            if let Some(endpoint) = asset_mcp {
                servers.push(json!({
                    "type":"http","name":"ferrite_asset_library",
                    "url":endpoint.as_str(),"headers":[]
                }));
            }
        }
        self.setup_request("session/new", json!({"cwd":cwd,"mcpServers":servers}), control)
    }
}

fn unsupported_request(acp: &mut Acp, message: Value) -> Result<(), String> {
    if let Some(id) = message.get("id").filter(|_| message["method"].is_string()) {
        acp.send(json!({
            "jsonrpc":"2.0","id":id,
            "error":{"code":-32601,"message":"Ferrite does not advertise this client capability."}
        }))?;
    }
    Ok(())
}

fn wait_for_process(mut process: Process, timeout: Duration) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(status) = process.0.try_wait().map_err(|e| e.to_string())? {
            return if status.success() {
                Ok(())
            } else {
                Err(
                    "Cursor CLI sign-in did not finish. Run `agent login` in a terminal and retry."
                        .into(),
                )
            };
        }
        if Instant::now() >= deadline {
            return Err("Cursor sign-in timed out. Try again when ready.".into());
        }
        thread::sleep(Duration::from_millis(100));
    }
}

#[tauri::command]
pub async fn cursor_login(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cli = cursor_cli().ok_or("Install the Cursor Agent CLI first.")?;
        let child = Command::new(cli)
            .arg("login")
            .current_dir(setup_dir(&app, "cursor-agent")?)
            .env_remove("NO_OPEN_BROWSER")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Could not start Cursor sign-in: {error}"))?;
        wait_for_process(Process(child), Duration::from_secs(300))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cursor_connection(app: AppHandle) -> Result<AgentConnection, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(cli) = cursor_cli() else {
            return Ok(AgentConnection::Missing);
        };
        let cwd = setup_dir(&app, "cursor-agent")?;
        let output = Command::new(&cli)
            .args(["status", "--format", "json"])
            .current_dir(&cwd)
            .stdin(Stdio::null())
            .output()
            .map_err(|e| e.to_string())?;
        let status = serde_json::from_slice::<Value>(&output.stdout).map_err(|_| {
            "Cursor CLI did not return authentication status. Update the Cursor CLI and retry."
        })?;
        if status["isAuthenticated"] != true {
            return Ok(AgentConnection::SignedOut);
        }

        let mut acp = Acp::start(&cli, &cwd)?;
        let session = acp.session(&cwd, AgentProvider::Cursor, None, &RunControl::default())?;
        let (_, _, models) = models_from_session(&session)
            .filter(|(_, _, models)| !models.is_empty())
            .ok_or(
                "Cursor Agent returned no selectable models. Update the Cursor CLI and retry.",
            )?;
        Ok(AgentConnection::Connected { models })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn opencode_connection(
    app: AppHandle,
    workspace: String,
) -> Result<AgentConnection, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let provider = AgentProvider::OpenCode;
        let Some(cli) = provider.executable() else {
            return Ok(AgentConnection::Missing);
        };
        let cwd = if workspace.trim().is_empty() {
            setup_dir(&app, "opencode")?
        } else {
            resolve_path_string(&workspace)
                .canonicalize()
                .map_err(|_| "The working folder is unavailable.")?
        };
        let mut acp = Acp::start(&cli, &cwd)?;
        let session = acp.session(&cwd, provider, None, &RunControl::default())?;
        let models = models_from_session(&session)
            .map(|(_, _, models)| models)
            .unwrap_or_default();
        Ok(if models.is_empty() {
            AgentConnection::NoModels
        } else {
            AgentConnection::Connected { models }
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRunRequest {
    run_id: String,
    provider: AgentProvider,
    workspace: String,
    model: String,
    prompt: Vec<Value>,
    #[serde(default)]
    read_only: bool,
    asset_library_base: Option<String>,
}

struct RemoveRun(String);
impl Drop for RemoveRun {
    fn drop(&mut self) {
        if let Ok(mut runs) = RUNS.lock() {
            runs.remove(&self.0);
        }
    }
}

#[tauri::command]
pub async fn agent_acp_run(
    request: AgentRunRequest,
    events: Channel<Value>,
) -> Result<String, String> {
    let asset_mcp = match request.asset_library_base.as_deref() {
        Some(base) => crate::asset_library::available_mcp_url(base).await,
        None => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let control = Arc::new(RunControl::default());
        {
            let mut runs = RUNS.lock().map_err(|e| e.to_string())?;
            if runs.contains_key(&request.run_id) {
                return Err("This agent run is already active.".into());
            }
            runs.insert(request.run_id.clone(), control.clone());
        }
        let _remove = RemoveRun(request.run_id.clone());
        let _ = events.send(json!({"type":"started"}));
        run_agent(request, asset_mcp.as_ref(), &control, |event| {
            events.send(event).map_err(|error| error.to_string())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

fn run_agent(
    request: AgentRunRequest,
    asset_mcp: Option<&url::Url>,
    control: &RunControl,
    emit: impl FnMut(Value) -> Result<(), String>,
) -> Result<String, String> {
    let cwd = resolve_path_string(&request.workspace)
        .canonicalize()
        .map_err(|_| "The chat working folder is unavailable.")?;
    if !cwd.is_dir() {
        return Err("The chat working folder is unavailable.".into());
    }
    let provider = request.provider;
    let cli = provider.executable().ok_or_else(|| {
        format!(
            "Install the {} CLI and reconnect in Models & providers.",
            provider.label()
        )
    })?;
    prompt_agent(
        &cli,
        &cwd,
        provider,
        &request.model,
        request.prompt,
        request.read_only,
        asset_mcp,
        control,
        emit,
    )
}

fn prompt_agent(
    cli: &Path,
    cwd: &Path,
    provider: AgentProvider,
    model: &str,
    prompt: Vec<Value>,
    read_only: bool,
    asset_mcp: Option<&url::Url>,
    control: &RunControl,
    mut emit: impl FnMut(Value) -> Result<(), String>,
) -> Result<String, String> {
    let mut acp = Acp::start(cli, cwd)?;
    let session = acp.session(cwd, provider, asset_mcp, control)?;
    let session_id = session["sessionId"]
        .as_str()
        .ok_or("The agent returned no session ID.")?;

    let (source, current, models) =
        models_from_session(&session).ok_or("The agent returned no model catalog.")?;
    if !models.iter().any(|entry| entry.id == model) {
        return Err(format!("This model is unavailable through {} in this workspace. Refresh the model list in Settings.", provider.label()));
    }
    if current != model {
        match source {
            ModelSource::Config(config_id) => {
                acp.setup_request(
                    "session/set_config_option",
                    json!({
                        "sessionId":session_id, "configId":config_id, "value":model,
                    }),
                    control,
                )?;
            }
            ModelSource::Legacy => {
                acp.setup_request(
                    "session/set_model",
                    json!({
                        "sessionId":session_id, "modelId":model,
                    }),
                    control,
                )?;
            }
        }
    }

    if read_only {
        select_read_only_mode(&mut acp, &session, session_id, control)?;
    }

    let id = acp.begin(
        "session/prompt",
        json!({"sessionId":session_id,"prompt":prompt}),
    )?;
    let result = acp.wait(id, TURN_TIMEOUT, control, |acp, message| {
        match message["method"].as_str() {
            Some("session/update") => {
                let update = &message["params"]["update"];
                match update["sessionUpdate"].as_str() {
                    Some("agent_message_chunk") if update["content"]["type"] == "text" => {
                        if let Some(text) = update["content"]["text"].as_str() {
                            emit(json!({"type":"text","text":text}))?;
                        }
                    }
                    Some("tool_call" | "tool_call_update") => {
                        emit(json!({"type":"tool","update":update}))?;
                    }
                    _ => {}
                }
                Ok(())
            }
            Some("session/request_permission") if read_only => {
                let params = &message["params"];
                let kind = match params["toolCall"]["kind"].as_str() {
                    Some("read" | "search") => "allow_once",
                    _ => "reject_once",
                };
                let option = params["options"].as_array().and_then(|options| {
                    options.iter().find(|option| option["kind"] == kind)
                });
                let outcome = match option {
                    Some(option) => json!({"outcome":"selected","optionId":option["optionId"]}),
                    None => json!({"outcome":"cancelled"}),
                };
                acp.reply(&message["id"], json!({"outcome":outcome}))
            }
            Some("session/request_permission") => {
                request_permission(acp, message, control, &mut emit)
            }
            _ => unsupported_request(acp, message),
        }
    });

    if control.cancelled.load(Ordering::Relaxed) {
        let _ = acp.send(
            json!({"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":session_id}}),
        );
        let cleanup = RunControl::default();
        let _ = acp.wait(id, Duration::from_secs(2), &cleanup, unsupported_request);
        return Ok("cancelled".into());
    }
    Ok(result?["stopReason"].as_str().unwrap_or("end_turn").into())
}

fn select_read_only_mode(
    acp: &mut Acp,
    session: &Value,
    session_id: &str,
    control: &RunControl,
) -> Result<(), String> {
    let modes = ["ask", "plan", "read-only", "readonly"];
    if let Some(config) = session["configOptions"].as_array().and_then(|options| {
        options.iter().find(|option| option["category"] == "mode" || option["id"] == "mode")
    }) {
        if let Some(value) = modes.iter().find(|value| {
            config["options"].as_array().is_some_and(|options| {
                options.iter().any(|option| option["value"] == **value)
            })
        }) {
            if config["currentValue"] != *value {
                acp.setup_request(
                    "session/set_config_option",
                    json!({"sessionId":session_id,"configId":config["id"],"value":value}),
                    control,
                )?;
            }
            return Ok(());
        }
    }
    let legacy = &session["modes"];
    if let Some(mode) = modes.iter().find(|mode| {
        legacy["availableModes"].as_array().is_some_and(|options| {
            options.iter().any(|option| option["id"] == **mode)
        })
    }) {
        if legacy["currentModeId"] != *mode {
            acp.setup_request(
                "session/set_mode",
                json!({"sessionId":session_id,"modeId":mode}),
                control,
            )?;
        }
        return Ok(());
    }
    Err("This provider did not offer a read-only mode for the contributor run.".into())
}

fn request_permission(
    acp: &mut Acp,
    message: Value,
    control: &RunControl,
    emit: &mut impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    let id = &message["id"];
    let request_id = id.to_string();
    let params = &message["params"];
    let (sender, answer) = mpsc::channel();
    control
        .answers
        .lock()
        .map_err(|e| e.to_string())?
        .insert(request_id.clone(), sender);
    let tool = &params["toolCall"];
    let title = tool["rawInput"]["command"]
        .as_str()
        .or(tool["title"].as_str())
        .unwrap_or("Agent tool");
    emit(json!({
        "type":"permission",
        "requestId":request_id,
        "title":title.chars().take(4000).collect::<String>(),
        "kind":tool["kind"],
    }))?;

    let approved = loop {
        if control.cancelled.load(Ordering::Relaxed) {
            break None;
        }
        match answer.recv_timeout(Duration::from_millis(100)) {
            Ok(approved) => break Some(approved),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break None,
        }
    };
    control
        .answers
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&request_id);
    let option = approved.and_then(|allowed| {
        let kind = if allowed { "allow_once" } else { "reject_once" };
        params["options"]
            .as_array()?
            .iter()
            .find(|option| option["kind"] == kind)?
            .get("optionId")
    });
    let outcome = match option {
        Some(option_id) => json!({"outcome":"selected", "optionId":option_id}),
        None => json!({"outcome":"cancelled"}),
    };
    acp.reply(id, json!({"outcome":outcome}))
}

#[tauri::command]
pub fn agent_acp_permission(
    run_id: String,
    request_id: String,
    approved: bool,
) -> Result<(), String> {
    if let Some(control) = RUNS.lock().map_err(|e| e.to_string())?.get(&run_id) {
        if let Some(sender) = control
            .answers
            .lock()
            .map_err(|e| e.to_string())?
            .remove(&request_id)
        {
            let _ = sender.send(approved);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn agent_acp_stop(run_id: String) -> Result<(), String> {
    if let Some(control) = RUNS.lock().map_err(|e| e.to_string())?.get(&run_id) {
        control.cancelled.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_legacy_cursor_model_catalog() {
        let session = json!({"models":{
            "currentModelId":"auto",
            "availableModels":[{"modelId":"claude-sonnet","name":"Claude Sonnet"}]
        }});
        let (source, current, models) = models_from_session(&session).unwrap();
        assert!(matches!(source, ModelSource::Legacy));
        assert_eq!(current, "auto");
        assert_eq!(models[0].id, "claude-sonnet");
    }

    #[cfg(unix)]
    #[test]
    fn selects_the_cursor_model_and_streams_the_answer() -> Result<(), String> {
        cursor_fixture(false)
    }

    #[cfg(unix)]
    #[test]
    fn contributor_uses_read_only_mode_and_rejects_edit_permission() -> Result<(), String> {
        cursor_fixture(true)
    }

    #[cfg(unix)]
    fn cursor_fixture(read_only: bool) -> Result<(), String> {
        use std::os::unix::fs::PermissionsExt;

        let cwd =
            std::env::temp_dir().join(format!("ferrite-cursor-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&cwd).map_err(|error| error.to_string())?;
        let result = (|| {
            let cli = cwd.join("cursor-agent");
            std::fs::write(&cli, r#"#!/bin/sh
while IFS= read -r line; do
  case "$line" in
    *'"method":"initialize"'*)
      printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"authMethods":[{"id":"cursor_login"}]}}' ;;
    *'"method":"authenticate"'*'"methodId":"cursor_login"'*)
      printf '%s\n' '{"jsonrpc":"2.0","id":2,"result":{}}' ;;
    *'"method":"session/new"'*)
      printf '%s\n' '{"jsonrpc":"2.0","id":3,"result":{"sessionId":"test","configOptions":[{"id":"model","category":"model","currentValue":"auto","options":[{"value":"auto","name":"Auto"},{"name":"Featured","options":[{"value":"sonnet","name":"Claude Sonnet"}]}]},{"id":"mode","category":"mode","currentValue":"agent","options":[{"value":"agent"},{"value":"ask"}]}]}}' ;;
    *'"method":"session/set_config_option"'*'"value":"sonnet"'*)
      printf '%s\n' '{"jsonrpc":"2.0","id":4,"result":{}}' ;;
    *'"method":"session/set_config_option"'*'"value":"ask"'*)
      readonly=1
      printf '%s\n' '{"jsonrpc":"2.0","id":5,"result":{"configOptions":[{"id":"mode","category":"mode","currentValue":"ask"}]}}' ;;
    *'"method":"session/prompt"'*'"text":"Review Cursor"'*)
      [ "$readonly" = 1 ] || exit 1
      printf '%s\n' '{"jsonrpc":"2.0","id":"edit-approval","method":"session/request_permission","params":{"toolCall":{"title":"Edit","kind":"edit"},"options":[{"optionId":"allow","kind":"allow_once"},{"optionId":"reject","kind":"reject_once"}]}}' ;;
    *'"id":"edit-approval"'*'"optionId":"reject"'*)
      printf '%s\n' '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"test","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Read-only review."}}}}'
      printf '%s\n' '{"jsonrpc":"2.0","id":6,"result":{"stopReason":"end_turn"}}' ;;
    *'"method":"session/prompt"'*'"text":"Hello Cursor"'*)
      printf '%s\n' '{"jsonrpc":"2.0","id":"approval","method":"session/request_permission","params":{"toolCall":{"title":"Fixture call","kind":"read"},"options":[{"optionId":"allow","kind":"allow_once"},{"optionId":"reject","kind":"reject_once"}]}}' ;;
    *'"id":"approval"'*'"optionId":"allow"'*)
      printf '%s\n' '{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"test","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hello from Sonnet."}}}}'
      printf '%s\n' '{"jsonrpc":"2.0","id":5,"result":{"stopReason":"end_turn"}}' ;;
    *) exit 1 ;;
  esac
done
"#).map_err(|error| error.to_string())?;
            std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o700))
                .map_err(|error| error.to_string())?;
            let control = RunControl::default();
            let mut text = String::new();
            let result = prompt_agent(
                &cli,
                &cwd,
                AgentProvider::Cursor,
                "sonnet",
                vec![json!({"type":"text","text":if read_only { "Review Cursor" } else { "Hello Cursor" }})],
                read_only,
                None,
                &control,
                |event| {
                    if event["type"] == "permission" {
                        let key = event["requestId"].as_str().unwrap();
                        control
                            .answers
                            .lock()
                            .unwrap()
                            .get(key)
                            .unwrap()
                            .send(true)
                            .unwrap();
                    }
                    if let Some(delta) = event["text"].as_str() {
                        text.push_str(delta);
                    }
                    Ok(())
                },
            )?;
            assert_eq!(result, "end_turn");
            let expected = if read_only { "Read-only review." } else { "Hello from Sonnet." };
            assert_eq!(text, expected);
            Ok(())
        })();
        let _ = std::fs::remove_dir_all(cwd);
        result
    }
}
