use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::Duration;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::projects::resolve_path_string;
use crate::workspace_tools::workspace_root;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalInfo {
    pub id: String,
    pub title: String,
    pub running: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TerminalOutputEvent {
    id: String,
    data: String,
}

struct TerminalSession {
    title: String,
    buffer: Arc<Mutex<String>>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    child: Arc<Mutex<Option<Box<dyn Child + Send + Sync>>>>,
    running: Arc<AtomicBool>,
}

fn drop_session(id: &str) {
    if let Ok(mut state) = TERMINALS.lock() {
        if let Some(session) = state.sessions.remove(id) {
            session.running.store(false, Ordering::SeqCst);
            if let Ok(mut child) = session.child.lock() {
                if let Some(mut proc) = child.take() {
                    let _ = proc.kill();
                }
            }
        }
    }
}

struct TerminalState {
    next_label: u32,
    sessions: HashMap<String, TerminalSession>,
}

static TERMINALS: LazyLock<Mutex<TerminalState>> = LazyLock::new(|| {
    Mutex::new(TerminalState {
        next_label: 1,
        sessions: HashMap::new(),
    })
});

fn default_shell() -> String {
    std::env::var("SHELL").unwrap_or_else(|_| {
        if cfg!(target_os = "windows") {
            "cmd.exe".into()
        } else {
            "/bin/sh".into()
        }
    })
}

fn resolve_cwd(cwd: Option<String>) -> Result<std::path::PathBuf, String> {
    match cwd {
        Some(raw) if !raw.trim().is_empty() => {
            let p = resolve_path_string(raw.trim());
            if !p.exists() {
                return Err(format!("cwd does not exist: {}", p.display()));
            }
            Ok(p.canonicalize().unwrap_or(p))
        }
        _ => workspace_root(),
    }
}

fn spawn_reader(
    app: AppHandle,
    id: String,
    mut reader: Box<dyn Read + Send>,
    buffer: Arc<Mutex<String>>,
    running: Arc<AtomicBool>,
) {
    thread::spawn(move || {
        let mut chunk_buf = [0u8; 8192];
        loop {
            match reader.read(&mut chunk_buf) {
                Ok(0) => break,
                Ok(n) => {
                    let text = String::from_utf8_lossy(&chunk_buf[..n]).into_owned();
                    if let Ok(mut guard) = buffer.lock() {
                        guard.push_str(&text);
                        if guard.len() > 512_000 {
                            let drop_n = guard.len() - 400_000;
                            guard.drain(..drop_n);
                        }
                    }
                    let _ = app.emit(
                        "terminal-output",
                        TerminalOutputEvent {
                            id: id.clone(),
                            data: text,
                        },
                    );
                }
                Err(_) => break,
            }
        }
        running.store(false, Ordering::SeqCst);
        drop_session(&id);
        let _ = app.emit("terminal-exit", TerminalOutputEvent {
            id,
            data: String::new(),
        });
    });
}

#[tauri::command]
pub fn terminal_spawn(
    app: AppHandle,
    title: Option<String>,
    cwd: Option<String>,
) -> Result<TerminalInfo, String> {
    let cwd = resolve_cwd(cwd)?;
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: 24,
            cols: 100,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;

    let shell = default_shell();
    let mut cmd = CommandBuilder::new(&shell);
    cmd.cwd(&cwd);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if !cfg!(target_os = "windows") {
        if shell.contains("zsh") {
            cmd.env("PROMPT_EOL_MARK", "");
            cmd.arg("-il");
        } else {
            cmd.arg("-i");
        }
    }

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Failed to spawn shell: {e}"))?;
    let child = Arc::new(Mutex::new(Some(child)));

    let mut master = pair.master;
    let reader = master
        .try_clone_reader()
        .map_err(|e| e.to_string())?;
    let writer = master.take_writer().map_err(|e| e.to_string())?;
    let master = Arc::new(Mutex::new(master));

    let id = Uuid::new_v4().to_string();
    let buffer = Arc::new(Mutex::new(String::new()));
    let running = Arc::new(AtomicBool::new(true));
    let writer = Arc::new(Mutex::new(writer));

    let mut state = TERMINALS
        .lock()
        .map_err(|e| format!("terminal lock poisoned: {e}"))?;
    let label = state.next_label;
    state.next_label += 1;
    let resolved_title = title
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| format!("Terminal {label}"));

    spawn_reader(
        app.clone(),
        id.clone(),
        reader,
        buffer.clone(),
        running.clone(),
    );

    state.sessions.insert(
        id.clone(),
        TerminalSession {
            title: resolved_title.clone(),
            buffer,
            writer,
            master,
            child,
            running,
        },
    );

    let _ = app.emit("terminal-spawned", TerminalInfo {
        id: id.clone(),
        title: resolved_title.clone(),
        running: true,
    });

    Ok(TerminalInfo {
        id,
        title: resolved_title,
        running: true,
    })
}

#[tauri::command]
pub fn terminal_list() -> Result<Vec<TerminalInfo>, String> {
    let state = TERMINALS
        .lock()
        .map_err(|e| format!("terminal lock poisoned: {e}"))?;
    Ok(state
        .sessions
        .iter()
        .map(|(id, s)| TerminalInfo {
            id: id.clone(),
            title: s.title.clone(),
            running: s.running.load(Ordering::SeqCst),
        })
        .collect())
}

#[tauri::command]
pub fn terminal_write(id: String, data: String) -> Result<(), String> {
    let state = TERMINALS
        .lock()
        .map_err(|e| format!("terminal lock poisoned: {e}"))?;
    let session = state
        .sessions
        .get(&id)
        .ok_or_else(|| format!("Unknown terminal: {id}"))?;
    let mut writer = session
        .writer
        .lock()
        .map_err(|e| format!("writer lock poisoned: {e}"))?;
    writer
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_resize(id: String, cols: u16, rows: u16) -> Result<(), String> {
    let cols = cols.max(2);
    let rows = rows.max(2);
    let state = TERMINALS
        .lock()
        .map_err(|e| format!("terminal lock poisoned: {e}"))?;
    let session = state
        .sessions
        .get(&id)
        .ok_or_else(|| format!("Unknown terminal: {id}"))?;
    let master = session
        .master
        .lock()
        .map_err(|e| format!("pty lock poisoned: {e}"))?;
    master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn terminal_kill(id: String) -> Result<(), String> {
    drop_session(&id);
    Ok(())
}

#[tauri::command]
pub fn terminal_read_tail(id: String, max_chars: Option<u32>) -> Result<String, String> {
    let max = max_chars.unwrap_or(12_000).min(48_000) as usize;
    let state = TERMINALS
        .lock()
        .map_err(|e| format!("terminal lock poisoned: {e}"))?;
    let session = state
        .sessions
        .get(&id)
        .ok_or_else(|| format!("Unknown terminal: {id}"))?;
    let guard = session
        .buffer
        .lock()
        .map_err(|e| format!("buffer lock poisoned: {e}"))?;
    if guard.len() <= max {
        Ok(guard.clone())
    } else {
        Ok(guard[guard.len() - max..].to_string())
    }
}

#[tauri::command]
pub fn terminal_exec(
    id: String,
    command: String,
    wait_ms: Option<u64>,
) -> Result<String, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("command is required".into());
    }
    let wait = wait_ms.unwrap_or(2500).min(30_000);
    terminal_write(id.clone(), format!("{trimmed}\n"))?;
    thread::sleep(Duration::from_millis(wait));
    terminal_read_tail(id, Some(16_000))
}