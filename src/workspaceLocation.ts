import type { Project } from "./chatWorkspace";
import { isTauriApp } from "./projectPaths";

export function canPickWorkspaceFolder(): boolean {
  return isTauriApp();
}

export async function pickWorkspaceDirectory(): Promise<string | null> {
  if (!isTauriApp()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    directory: true,
    multiple: false,
    title: "Choose working folder",
  });
  return typeof picked === "string" ? picked : null;
}

export async function findProjectIdForPath(
  picked: string,
  projects: Project[],
): Promise<string | null> {
  if (!isTauriApp() || !picked.trim()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const pickedKey = await invoke<string>("normalize_path_key", { path: picked });
  for (const project of projects) {
    const raw = project.path?.trim();
    if (!raw) continue;
    try {
      const key = await invoke<string>("normalize_path_key", { path: raw });
      if (key === pickedKey) return project.id;
    } catch {
      continue;
    }
  }
  return null;
}

export async function syncWorkspaceRoot(path: string | null): Promise<void> {
  if (!isTauriApp()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  const trimmed = path?.trim() ?? "";
  await invoke("set_workspace_root", {
    path: trimmed.length > 0 ? trimmed : null,
  });
}