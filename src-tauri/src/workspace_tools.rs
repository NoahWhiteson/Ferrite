use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use similar::TextDiff;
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

pub(crate) fn resolve_under_workspace(rel: &str) -> Result<PathBuf, String> {
    resolve_under_root(&workspace_root()?, rel)
}

pub(crate) fn resolve_under_root(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let relative = Path::new(rel.trim().trim_start_matches('/'));
    if relative
        .components()
        .any(|part| !matches!(part, Component::Normal(_) | Component::CurDir))
    {
        return Err("path must be relative to the workspace".into());
    }

    let root = root.canonicalize().map_err(|error| error.to_string())?;
    let target = root.join(relative);
    for ancestor in target.ancestors() {
        match fs::symlink_metadata(ancestor) {
            Ok(_) => {
                let resolved = ancestor.canonicalize().map_err(|error| error.to_string())?;
                if !resolved.starts_with(&root) {
                    return Err("path outside workspace".into());
                }
                let suffix = target
                    .strip_prefix(ancestor)
                    .map_err(|error| error.to_string())?;
                return Ok(if suffix.as_os_str().is_empty() {
                    resolved
                } else {
                    resolved.join(suffix)
                });
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("invalid workspace path".into())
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
    write_workspace_file(&p, &content)
}

pub(crate) fn write_workspace_file(p: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(p, content).map_err(|e| e.to_string())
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

fn rel_display(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

#[tauri::command]
pub fn workspace_rename_file(path: String, new_name: String) -> Result<String, String> {
    let name = new_name.trim();
    if name.is_empty() {
        return Err("new_name is required".into());
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err("new_name must be a single file name (no slashes or ..)".into());
    }
    let src = resolve_under_workspace(&path)?;
    if !src.exists() {
        return Err(format!("not found: {path}"));
    }
    let parent = src
        .parent()
        .ok_or_else(|| "invalid source path".to_string())?;
    let dest = parent.join(name);
    let root = workspace_root()?;
    if dest.exists() {
        return Err(format!("already exists: {}", rel_display(&root, &dest)));
    }
    fs::rename(&src, &dest).map_err(|e| e.to_string())?;
    Ok(rel_display(&root, &dest))
}

#[tauri::command]
pub fn workspace_move_file(from: String, to: String) -> Result<String, String> {
    let src = resolve_under_workspace(&from)?;
    if !src.exists() {
        return Err(format!("not found: {from}"));
    }
    let dest = resolve_under_workspace(&to)?;
    if dest.exists() {
        return Err(format!("destination already exists: {to}"));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&src, &dest).map_err(|e| e.to_string())?;
    let root = workspace_root()?;
    Ok(rel_display(&root, &dest))
}

fn workspace_grep_impl(
    pattern: String,
    path: Option<String>,
    ignore_case: Option<bool>,
) -> Result<String, String> {
    let pat = pattern.trim();
    if pat.is_empty() {
        return Err("pattern is required".into());
    }
    let root = workspace_root()?;
    let start = match path {
        Some(p) if !p.trim().is_empty() => resolve_under_workspace(&p)?,
        _ => root.clone(),
    };
    if !start.exists() {
        return Err("grep path does not exist".into());
    }

    let search_path = start.to_string_lossy();
    let ic = ignore_case.unwrap_or(false);

    let mut rg = Command::new("rg");
    rg.arg("--line-number")
        .arg("--color=never")
        .arg("--no-heading")
        .arg("--max-count")
        .arg("30")
        .arg("--max-columns")
        .arg("240")
        .arg("-g")
        .arg("!node_modules")
        .arg("-g")
        .arg("!target")
        .arg("-g")
        .arg("!.git")
        .arg("-g")
        .arg("!dist");
    if ic {
        rg.arg("-i");
    }
    let rg_out = rg
        .arg(pat)
        .arg(&*search_path)
        .current_dir(&root)
        .output();

    match rg_out {
        Ok(output) if output.status.success() || output.status.code() == Some(1) => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let trimmed = stdout.trim();
            if trimmed.is_empty() {
                return Ok("(no matches)".into());
            }
            let lines: Vec<&str> = trimmed.lines().take(120).collect();
            let body = lines.join("\n");
            let clipped = if trimmed.lines().count() > lines.len() {
                format!("{body}\n… [truncated]")
            } else {
                body
            };
            Ok(clipped)
        }
        Ok(output) => {
            let stderr = String::from_utf8_lossy(&output.stderr);
            if stderr.contains("regex parse error") {
                return Err(format!("invalid pattern for ripgrep: {stderr}"));
            }
            Err(if stderr.is_empty() {
                "ripgrep failed".into()
            } else {
                stderr.trim().into()
            })
        }
        Err(_) => grep_fallback(&root, &start, pat, ic),
    }
}

#[tauri::command]
pub async fn workspace_grep(
    pattern: String,
    path: Option<String>,
    ignore_case: Option<bool>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        workspace_grep_impl(pattern, path, ignore_case)
    })
    .await
    .map_err(|e| format!("grep task failed: {e}"))?
}

fn grep_fallback(root: &Path, start: &Path, pattern: &str, ignore_case: bool) -> Result<String, String> {
    let needle = if ignore_case {
        pattern.to_ascii_lowercase()
    } else {
        pattern.to_string()
    };
    let mut lines_out: Vec<String> = Vec::new();
    grep_fallback_dir(start, root, &needle, ignore_case, pattern, &mut lines_out, 120);
    if lines_out.is_empty() {
        Ok("(no matches; install ripgrep for regex — brew install ripgrep)".into())
    } else {
        Ok(lines_out.join("\n"))
    }
}

fn grep_fallback_dir(
    dir: &Path,
    root: &Path,
    needle: &str,
    ignore_case: bool,
    raw_pat: &str,
    out: &mut Vec<String>,
    limit: usize,
) {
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
        if path.is_dir() {
            if matches!(name.as_str(), "node_modules" | "target" | "dist" | ".git") {
                continue;
            }
            grep_fallback_dir(&path, root, needle, ignore_case, raw_pat, out, limit);
            continue;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            let rel = rel_display(root, &path);
            for (i, line) in text.lines().enumerate() {
                if out.len() >= limit {
                    break;
                }
                let hay = if ignore_case {
                    line.to_ascii_lowercase()
                } else {
                    line.to_string()
                };
                if hay.contains(needle) || line.contains(raw_pat) {
                    out.push(format!("{}:{}:{}", rel, i + 1, line));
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

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StagedAttachment {
    pub relative_path: String,
    pub file_name: String,
    pub size_bytes: u64,
}

fn sanitize_attachment_file_name(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return "file".to_string();
    }
    trimmed
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

fn stage_attachment_dest(file_name: &str) -> Result<(String, PathBuf), String> {
    let stem = format!(
        "{}_{}",
        uuid::Uuid::new_v4().simple(),
        sanitize_attachment_file_name(file_name)
    );
    let relative_path = format!(".ade/attachments/{stem}");
    let dest = resolve_under_workspace(&relative_path)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    Ok((relative_path, dest))
}

#[tauri::command]
pub fn stage_workspace_attachment(source_path: String) -> Result<StagedAttachment, String> {
    let src = PathBuf::from(source_path.trim());
    if !src.is_file() {
        return Err("source file not found".into());
    }
    let file_name = src
        .file_name()
        .ok_or_else(|| "invalid source file name".to_string())?
        .to_string_lossy()
        .into_owned();
    let (relative_path, dest) = stage_attachment_dest(&file_name)?;
    fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(StagedAttachment {
        relative_path,
        file_name,
        size_bytes,
    })
}

#[tauri::command]
pub fn stage_workspace_attachment_bytes(
    file_name: String,
    bytes: Vec<u8>,
) -> Result<StagedAttachment, String> {
    if bytes.is_empty() {
        return Err("empty attachment".into());
    }
    let name = file_name.trim();
    let file_name = if name.is_empty() {
        "pasted-file".to_string()
    } else {
        name.to_string()
    };
    let (relative_path, dest) = stage_attachment_dest(&file_name)?;
    fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    Ok(StagedAttachment {
        relative_path,
        file_name,
        size_bytes: bytes.len() as u64,
    })
}

pub(crate) fn attachment_mime(ext: Option<&str>) -> &'static str {
    match ext.map(|s| s.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        Some("svg") => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn workspace_attachment_image_data_url(
    relative_path: String,
    max_bytes: u64,
) -> Result<String, String> {
    let path = resolve_under_workspace(relative_path.trim())?;
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > max_bytes {
        return Err(format!("image exceeds {max_bytes} byte cap"));
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let ext = path.extension().and_then(|e| e.to_str());
    let mime = attachment_mime(ext);
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let b64 = STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{b64}"))
}

#[tauri::command]
pub fn workspace_attachment_pdf_text(
    relative_path: String,
    max_chars: usize,
) -> Result<String, String> {
    let path = resolve_under_workspace(relative_path.trim())?;
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let text = pdf_extract::extract_text_from_mem(&bytes).map_err(|e| e.to_string())?;
    let mut out = String::new();
    for ch in text.chars().take(max_chars) {
        out.push(ch);
    }
    Ok(out)
}

fn should_skip_rel_path(rel: &str) -> bool {
    rel.split('/').any(|seg| {
        seg == "node_modules"
            || seg == "target"
            || seg == "dist"
            || seg == ".git"
            || seg == ".ade"
    })
}

fn run_git(args: &[&str], strict: bool) -> Result<String, String> {
    let cwd = workspace_root()?;
    let output = Command::new("git")
        .args(args)
        .current_dir(&cwd)
        .output()
        .map_err(|e| format!("Failed to run git: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let code = output.status.code().unwrap_or(-1);
    let mut combined = String::new();
    if !stdout.is_empty() {
        combined.push_str(stdout.as_ref());
    }
    if !stderr.is_empty() {
        if !combined.is_empty() {
            combined.push('\n');
        }
        combined.push_str(stderr.as_ref());
    }
    if combined.trim().is_empty() {
        combined = format!("(exit {code}, no output)");
    } else if code != 0 {
        combined.push_str(&format!("\n\n[git exit {code}]"));
    }
    if strict && code != 0 {
        return Err(combined);
    }
    Ok(combined)
}

#[tauri::command]
pub fn workspace_glob_files(pattern: String, path: Option<String>) -> Result<String, String> {
    let root = workspace_root()?;
    let base = match path.as_deref() {
        Some(p) if !p.trim().is_empty() => resolve_under_workspace(p)?,
        _ => root.clone(),
    };
    let pat = pattern.trim();
    if pat.is_empty() {
        return Err("pattern is required".into());
    }
    let glob_str = if pat.contains('*') || pat.contains('?') {
        if pat.contains('/') || pat.contains('\\') {
            let joined = base.join(pat);
            joined.to_string_lossy().into_owned()
        } else {
            format!("{}/**/{}", base.to_string_lossy(), pat)
        }
    } else {
        format!("{}/**/{}", base.to_string_lossy(), pat)
    };
    let mut matches: Vec<String> = Vec::new();
    for entry in glob::glob(&glob_str).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?;
        if !path.starts_with(&root) {
            continue;
        }
        let rel = rel_display(&root, &path);
        if should_skip_rel_path(&rel) {
            continue;
        }
        if path.is_file() {
            matches.push(rel);
        }
        if matches.len() >= 500 {
            break;
        }
    }
    matches.sort();
    if matches.is_empty() {
        Ok("No files matched.".into())
    } else {
        Ok(matches.join("\n"))
    }
}

#[tauri::command]
pub fn workspace_diff_file(path: String, content: String) -> Result<String, String> {
    let p = resolve_under_workspace(path.trim())?;
    let old = if p.is_file() {
        fs::read_to_string(&p).unwrap_or_default()
    } else {
        String::new()
    };
    let new = content;
    if old == new {
        return Ok("(no changes)".into());
    }
    let diff = TextDiff::from_lines(&old, &new);
    let unified = diff
        .unified_diff()
        .context_radius(3)
        .header(&format!("a/{}", path.trim()), &format!("b/{}", path.trim()))
        .to_string();
    Ok(unified)
}

#[tauri::command]
pub fn workspace_git_status() -> Result<String, String> {
    run_git(&["status", "-sb"], false)
}

#[tauri::command]
pub fn workspace_git_diff(
    path: Option<String>,
    staged: Option<bool>,
) -> Result<String, String> {
    let mut args: Vec<&str> = vec!["diff"];
    if staged.unwrap_or(false) {
        args.push("--staged");
    }
    let path_owned;
    if let Some(p) = path.as_deref() {
        if !p.trim().is_empty() {
            path_owned = p.trim().to_string();
            args.push("--");
            args.push(path_owned.as_str());
        }
    }
    run_git(&args, false)
}

#[tauri::command]
pub fn workspace_git_commit(message: String, add_all: Option<bool>) -> Result<String, String> {
    let msg = message.trim();
    if msg.is_empty() {
        return Err("commit message is required".into());
    }
    if add_all.unwrap_or(true) {
        let _ = run_git(&["add", "-A"], false);
    }
    run_git(&["commit", "-m", msg], true)
}
