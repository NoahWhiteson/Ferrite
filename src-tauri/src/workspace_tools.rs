use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

use crate::projects::resolve_path_string;

static WORKSPACE_ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);

pub fn workspace_root() -> Result<PathBuf, String> {
    if let Ok(guard) = WORKSPACE_ROOT.lock() {
        if let Some(ref path) = *guard {
            return Ok(path.clone());
        }
    }
    std::env::current_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_workspace_root(path: Option<String>) -> Result<(), String> {
    let mut guard = WORKSPACE_ROOT
        .lock()
        .map_err(|e| format!("workspace lock poisoned: {e}"))?;
    *guard = match path {
        None => None,
        Some(raw) if raw.trim().is_empty() => None,
        Some(raw) => {
            let resolved = resolve_path_string(raw.trim());
            let canon = resolved.canonicalize().unwrap_or(resolved);
            Some(canon)
        }
    };
    Ok(())
}

#[tauri::command]
pub fn workspace_root_path() -> Result<String, String> {
    Ok(workspace_root()?.to_string_lossy().into_owned())
}

fn resolve_under_workspace(rel: &str) -> Result<PathBuf, String> {
    let root = workspace_root()?;
    let trimmed = rel.trim().trim_start_matches('/');
    if trimmed.contains("..") {
        return Err("path may not contain ..".into());
    }
    let joined = root.join(trimmed);
    let root_canon = root.canonicalize().unwrap_or(root);
    let target = if joined.exists() || joined.parent().is_some() {
        if joined.exists() {
            joined.canonicalize().map_err(|e| e.to_string())?
        } else {
            joined
        }
    } else {
        joined
    };

    if target.exists() {
        let canon = target.canonicalize().map_err(|e| e.to_string())?;
        if !canon.starts_with(&root_canon) {
            return Err("path outside workspace".into());
        }
        return Ok(canon);
    }

    let parent = target
        .parent()
        .ok_or_else(|| "invalid path".to_string())?;
    let parent_canon = if parent.exists() {
        parent.canonicalize().map_err(|e| e.to_string())?
    } else {
        parent.to_path_buf()
    };
    if !parent_canon.starts_with(&root_canon) {
        return Err("path outside workspace".into());
    }
    Ok(target)
}

#[tauri::command]
pub fn workspace_read_file(path: String) -> Result<String, String> {
    let p = resolve_under_workspace(&path)?;
    if !p.is_file() {
        return Err(format!("not a file: {path}"));
    }
    fs::read_to_string(&p).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn workspace_write_file(path: String, content: String) -> Result<(), String> {
    let p = resolve_under_workspace(&path)?;
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&p, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn workspace_delete_file(path: String) -> Result<(), String> {
    let p = resolve_under_workspace(&path)?;
    if p.is_dir() {
        fs::remove_dir_all(&p).map_err(|e| e.to_string())
    } else {
        fs::remove_file(&p).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn workspace_list_directory(path: String) -> Result<String, String> {
    let p = resolve_under_workspace(&path)?;
    if !p.is_dir() {
        return Err(format!("not a directory: {path}"));
    }
    let mut names: Vec<String> = fs::read_dir(&p)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let kind = if e.path().is_dir() { "dir" } else { "file" };
            format!("{name}\t{kind}")
        })
        .collect();
    names.sort();
    Ok(names.join("\n"))
}

fn search_dir(dir: &Path, query: &str, base: &Path, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= limit {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') && name != "." {
            continue;
        }
        let rel = path
            .strip_prefix(base)
            .unwrap_or(&path)
            .to_string_lossy()
            .replace('\\', "/");

        if name.contains(query) || rel.contains(query) {
            out.push(rel.clone());
        }

        if path.is_dir() {
            if name == "node_modules"
                || name == "target"
                || name == "dist"
                || name == ".git"
            {
                continue;
            }
            search_dir(&path, query, base, out, limit);
        } else if out.len() < limit {
            if let Ok(text) = fs::read_to_string(&path) {
                if text.contains(query) {
                    out.push(format!("{rel} (content match)"));
                }
            }
        }
    }
}

#[tauri::command]
pub fn workspace_search_files(query: String, path: Option<String>) -> Result<String, String> {
    let q = query.trim();
    if q.is_empty() {
        return Err("query required".into());
    }
    let root = workspace_root()?;
    let start = match path {
        Some(p) if !p.trim().is_empty() => resolve_under_workspace(&p)?,
        _ => root.clone(),
    };
    if !start.is_dir() {
        return Err("search path must be a directory".into());
    }
    let base = workspace_root()?;
    let mut hits = Vec::new();
    search_dir(&start, q, &base, &mut hits, 80);
    hits.sort();
    hits.dedup();
    Ok(hits.join("\n"))
}

#[tauri::command]
pub fn workspace_run_command(command: String, wait_ms: Option<u64>) -> Result<String, String> {
    let _wait = wait_ms;
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("command is required".into());
    }
    let cwd = workspace_root()?;
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let output = Command::new(&shell)
        .arg("-c")
        .arg(trimmed)
        .current_dir(&cwd)
        .output()
        .map_err(|e| format!("Failed to run command: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let code = output.status.code().unwrap_or(-1);
    let mut combined = String::new();
    if !stdout.is_empty() {
        combined.push_str(stdout.as_ref());
    }
    if !stderr.is_empty() {
        if !combined.is_empty() {
            combined.push_str("\n--- stderr ---\n");
        }
        combined.push_str(stderr.as_ref());
    }
    if combined.is_empty() {
        combined = format!("(exit {code}, no output)");
    } else {
        combined.push_str(&format!("\n\n[exit {code}]"));
    }
    Ok(combined)
}