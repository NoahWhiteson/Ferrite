use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use similar::{ChangeTag, TextDiff};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

use crate::workspace_tools::{
    attachment_mime, resolve_under_root, resolve_under_workspace, workspace_root,
    write_workspace_file,
};

const MAX_TEXT_BYTES: usize = 1024 * 1024;
const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
const MAX_DIFF_BYTES: usize = 512 * 1024;

static FILE_CHANGE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePreview {
    name: String,
    path: String,
    #[serde(flatten)]
    content: PreviewContent,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum PreviewContent {
    Text { text: String },
    Image { url: String },
    Unsupported { message: String },
}

fn read_with_limit(reader: impl Read, limit: usize) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    Ok(bytes)
}

fn read_preview(path: &Path, label: String) -> Result<FilePreview, String> {
    if !path.is_file() {
        return Err("This path does not point to an available file.".into());
    }
    let name = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| label.clone());
    let ext = path.extension().and_then(|ext| ext.to_str());
    let mime = match ext.map(str::to_ascii_lowercase).as_deref() {
        Some("avif") => "image/avif",
        Some("ico") => "image/x-icon",
        _ => attachment_mime(ext),
    };
    let image = mime.starts_with("image/");
    let limit = if image {
        MAX_IMAGE_BYTES
    } else {
        MAX_TEXT_BYTES
    };
    let file = File::open(path).map_err(|error| error.to_string())?;
    let bytes = read_with_limit(file, limit).map_err(|error| error.to_string())?;

    let content = if bytes.len() > limit {
        PreviewContent::Unsupported {
            message: format!(
                "This file exceeds the {} MB preview limit.",
                limit / 1024 / 1024
            ),
        }
    } else if image {
        PreviewContent::Image {
            url: format!("data:{mime};base64,{}", STANDARD.encode(bytes)),
        }
    } else {
        match String::from_utf8(bytes) {
            Ok(text) if !text.contains('\0') => PreviewContent::Text {
                text: text.strip_prefix('\u{feff}').unwrap_or(&text).to_owned(),
            },
            _ => PreviewContent::Unsupported {
                message: "This file format has no preview.".into(),
            },
        }
    };

    Ok(FilePreview {
        name,
        path: label,
        content,
    })
}

#[tauri::command]
pub async fn pick_file_preview(app: AppHandle) -> Result<Option<FilePreview>, String> {
    let mut picker = app.dialog().file().set_title("Open File");
    if let Ok(root) = workspace_root() {
        if root.is_dir() {
            picker = picker.set_directory(root);
        }
    }
    let Some(picked) = picker.blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|error| error.to_string())?;
    read_preview(&path, path.to_string_lossy().into_owned()).map(Some)
}

#[tauri::command]
pub async fn workspace_preview_file(path: String) -> Result<FilePreview, String> {
    let resolved = resolve_under_workspace(&path)?;
    read_preview(&resolved, path)
}

#[tauri::command]
pub async fn workspace_reveal_file(path: String) -> Result<(), String> {
    let resolved = resolve_under_workspace(&path)?;
    tauri_plugin_opener::reveal_item_in_dir(&resolved).map_err(|error| error.to_string())
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    #[serde(skip_serializing_if = "Option::is_none")]
    lines_added: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lines_removed: Option<usize>,
    edit_diff_id: Option<String>,
}

fn diff_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("edit-diffs"))
        .map_err(|error| error.to_string())
}

fn capture_diff(
    dir: Result<PathBuf, String>,
    path: &str,
    before: &str,
    after: &str,
) -> Result<FileChange, String> {
    let diff = TextDiff::configure()
        .deadline(Instant::now() + Duration::from_millis(150))
        .diff_lines(before, after);
    let mut added = 0;
    let mut removed = 0;
    for change in diff.iter_all_changes() {
        match change.tag() {
            ChangeTag::Insert => added += 1,
            ChangeTag::Delete => removed += 1,
            ChangeTag::Equal => {}
        }
    }
    let mut change = FileChange {
        lines_added: Some(added),
        lines_removed: Some(removed),
        edit_diff_id: None,
    };
    let patch = diff
        .unified_diff()
        .context_radius(3)
        .header(&format!("a/{path}"), &format!("b/{path}"))
        .to_string();

    if patch.len() <= MAX_DIFF_BYTES {
        let dir = dir?;
        fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
        let id = Uuid::new_v4().to_string();
        let path = dir.join(&id);
        match fs::write(&path, patch) {
            Ok(()) => change.edit_diff_id = Some(id),
            Err(error) => {
                let _ = fs::remove_file(path);
                return Err(error.to_string());
            }
        }
    }
    Ok(change)
}

#[tauri::command]
pub async fn workspace_apply_file_change(
    app: AppHandle,
    path: String,
    content: Option<String>,
) -> Result<FileChange, String> {
    let _guard = FILE_CHANGE_LOCK.lock().map_err(|error| error.to_string())?;
    let resolved = resolve_under_workspace(&path)?;
    apply_file_change(&resolved, &path, content.as_deref(), diff_directory(&app))
}

fn apply_file_change(
    resolved: &Path,
    path: &str,
    content: Option<&str>,
    diff_dir: Result<PathBuf, String>,
) -> Result<FileChange, String> {
    let before = match fs::metadata(resolved) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_DIFF_BYTES as u64 => File::open(resolved)
            .and_then(|file| read_with_limit(file, MAX_DIFF_BYTES))
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .filter(|text| text.len() <= MAX_DIFF_BYTES && !text.contains('\0')),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Some(String::new()),
        _ => None,
    };
    let after = content.unwrap_or("");

    match content {
        Some(text) => write_workspace_file(resolved, text)?,
        None if resolved.is_dir() => {
            fs::remove_dir_all(resolved).map_err(|error| error.to_string())?
        }
        None => fs::remove_file(resolved).map_err(|error| error.to_string())?,
    }

    if let Some(before) = before.filter(|_| after.len() <= MAX_DIFF_BYTES) {
        match capture_diff(diff_dir, path, &before, after) {
            Ok(change) => return Ok(change),
            Err(error) => eprintln!("Could not save file edit diff: {error}"),
        }
    }
    Ok(FileChange::default())
}

#[tauri::command]
pub async fn read_edit_diff(app: AppHandle, id: String) -> Result<String, String> {
    let id = Uuid::parse_str(&id).map_err(|_| "Invalid edit reference.")?;
    let file = File::open(diff_directory(&app)?.join(id.to_string()))
        .map_err(|error| error.to_string())?;
    let bytes = read_with_limit(file, MAX_DIFF_BYTES).map_err(|error| error.to_string())?;
    if bytes.len() > MAX_DIFF_BYTES {
        return Err("This recorded diff exceeds the preview limit.".into());
    }
    String::from_utf8(bytes).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn workspace_preview_git_diff(path: String) -> Result<String, String> {
    let root = workspace_root()?;
    resolve_under_root(&root, &path)?;
    let rel = path.trim().trim_start_matches('/');
    if rel.is_empty() || rel == "." || Path::new(rel).is_absolute() {
        return Err("Choose a workspace file to review.".into());
    }

    let mut git = Command::new("git")
        .args([
            "--literal-pathspecs",
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "HEAD",
            "--",
            rel,
        ])
        .current_dir(root)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| error.to_string())?;
    let stdout = git.stdout.take().expect("git standard output is piped");
    let bytes = read_with_limit(stdout, MAX_DIFF_BYTES);
    if !matches!(&bytes, Ok(data) if data.len() <= MAX_DIFF_BYTES) {
        let _ = git.kill();
        let _ = git.wait();
        return Err("The working-tree diff exceeds the preview limit or could not be read.".into());
    }
    if !git.wait().map_err(|error| error.to_string())?.success() {
        return Err("A working-tree diff requires a Git repository with a commit.".into());
    }
    Ok(String::from_utf8_lossy(&bytes.map_err(|error| error.to_string())?).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_keep_separate_patches_after_the_file_changes_again() -> Result<(), String> {
        let root = std::env::temp_dir().join(format!("ferrite-file-viewer-{}", Uuid::new_v4()));
        fs::create_dir(&root).map_err(|error| error.to_string())?;
        let result = (|| {
            let dir = root.join("diffs");
            let name = "src/example.rs";
            let path = resolve_under_root(&root, name)?;
            let before = "fn main() {\n    println!(\"before\");\n}\n";
            let after = "fn main() {\n    println!(\"after\");\n}\n";
            let created = apply_file_change(&path, name, Some(before), Ok(dir.clone()))?;
            assert_eq!(
                (created.lines_added, created.lines_removed),
                (Some(3), Some(0))
            );

            let resolved = resolve_under_root(&root, name)?;
            let edited = apply_file_change(&resolved, name, Some(after), Ok(dir.clone()))?;
            let deleted = apply_file_change(&resolved, name, None, Ok(dir.clone()))?;
            assert_eq!(
                (edited.lines_added, edited.lines_removed),
                (Some(1), Some(1))
            );
            assert_eq!(
                (deleted.lines_added, deleted.lines_removed),
                (Some(0), Some(3))
            );
            assert!(!resolved.exists());

            let patch = fs::read_to_string(dir.join(edited.edit_diff_id.unwrap()))
                .map_err(|error| error.to_string())?;
            assert!(patch.contains("-    println!(\"before\");"));
            assert!(patch.contains("+    println!(\"after\");"));
            Ok(())
        })();
        let _ = fs::remove_dir_all(root);
        result
    }
}
