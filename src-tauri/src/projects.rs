use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

fn home_dir() -> Result<PathBuf, String> {
    if let Ok(h) = std::env::var("HOME") {
        if !h.is_empty() {
            return Ok(PathBuf::from(h));
        }
    }
  if let Ok(h) = std::env::var("USERPROFILE") {
        if !h.is_empty() {
            return Ok(PathBuf::from(h));
        }
    }
    Err("Could not resolve home directory".into())
}

fn slugify(title: &str) -> String {
    let mut out = String::new();
    let mut prev_hyphen = false;
    for ch in title.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_hyphen = false;
        } else if !prev_hyphen && !out.is_empty() {
            out.push('-');
            prev_hyphen = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "project".to_string()
    } else {
        out
    }
}

fn ferrite_documents_dir() -> Result<PathBuf, String> {
    Ok(home_dir()?.join("Documents").join("Ferrite"))
}

#[tauri::command]
pub fn default_workspace_path() -> Result<String, String> {
    let path = ferrite_documents_dir()?.join("Workspace");
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn ensure_default_workspace() -> Result<String, String> {
    let path = ferrite_documents_dir()?.join("Workspace");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let canon = path.canonicalize().unwrap_or(path);
    Ok(canon.to_string_lossy().into_owned())
}

fn sanitize_chat_folder_id(chat_id: &str) -> String {
    let trimmed = chat_id.trim();
    if trimmed.is_empty() {
        return "chat".to_string();
    }
    let mut out = String::new();
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        "chat".to_string()
    } else {
        out
    }
}

/// Creates `{parent_workspace}/chats/{chat_id}` and returns the canonical path.
#[tauri::command]
pub fn ensure_chat_workspace_directory(
    parent_workspace: String,
    chat_id: String,
) -> Result<String, String> {
    let parent_raw = parent_workspace.trim();
    if parent_raw.is_empty() {
        return Err("parent workspace is required".into());
    }
    let parent = resolve_path_string(parent_raw);
    fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let folder = sanitize_chat_folder_id(&chat_id);
    let chat_dir = parent.join("chats").join(folder);
    fs::create_dir_all(&chat_dir).map_err(|e| e.to_string())?;
    let canon = chat_dir.canonicalize().unwrap_or(chat_dir);
    Ok(canon.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn default_project_path(title: String) -> Result<String, String> {
    let slug = slugify(&title);
    let path = ferrite_documents_dir()?.join(slug);
    Ok(path.to_string_lossy().into_owned())
}

pub fn resolve_path_string(path: &str) -> PathBuf {
    let trimmed = path.trim();
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Ok(home) = home_dir() {
            return home.join(rest);
        }
    }
    if trimmed == "~" {
        if let Ok(home) = home_dir() {
            return home;
        }
    }
    PathBuf::from(trimmed)
}

#[tauri::command]
pub fn ensure_project_directory(path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Path is required".into());
    }
    let p = resolve_path_string(trimmed);
    fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    let canon = p.canonicalize().unwrap_or(p);
    Ok(canon.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn normalize_path_key(path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Path is required".into());
    }
    let p = resolve_path_string(trimmed);
    let canon = p.canonicalize().unwrap_or(p);
    Ok(canon.to_string_lossy().to_lowercase())
}

#[tauri::command]
pub fn open_workspace_folder(path: String, app: AppHandle) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Path is required".into());
    }
    let p = resolve_path_string(trimmed);
    app.opener()
        .open_path(p.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| e.to_string())
}