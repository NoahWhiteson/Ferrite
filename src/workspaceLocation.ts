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

/** Chat tool roots live at `{parent}/chats/{id}` — show the parent in the composer. */
export function parentWorkspaceForDisplay(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  const match = trimmed.match(/^(.+)[/\\]chats[/\\][^/\\]+$/);
  return match?.[1] ?? trimmed;
}

function compactPathLabel(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return trimmed;
  const parts = trimmed.split(/[/\\]/).filter(Boolean);
  if (parts.length <= 3) return trimmed;
  return `…/${parts.slice(-2).join("/")}`;
}

export function formatComposerWorkspaceLabel(
  path: string,
  opts: { hasCustomParent: boolean },
): { text: string; isHint: boolean } {
  const parent = parentWorkspaceForDisplay(path);
  if (!parent) {
    return { text: "Choose parent folder", isHint: true };
  }
  const defaultWorkspace =
    /[/\\]Documents[/\\]Ferrite[/\\]Workspace$/i.test(parent) ||
    /[/\\]Ferrite[/\\]Workspace$/i.test(parent);
  if (!opts.hasCustomParent && defaultWorkspace) {
    return { text: "Create a folder for me", isHint: true };
  }
  return { text: compactPathLabel(parent), isHint: false };
}