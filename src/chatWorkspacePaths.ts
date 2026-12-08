import type { Chat } from "./chatStore";
import type { Project } from "./chatWorkspace";
import { DEFAULT_WORKSPACE_PATH, isTauriApp } from "./projectPaths";

function sanitizeChatFolderId(chatId: string): string {
  return chatId.replace(/[^a-zA-Z0-9_-]+/g, "_");
}

export async function ensureParentWorkspacePath(
  opts: {
    sessionWorkspacePath: string | null;
    sessionProjectId: string | null;
    projects: Project[];
  },
): Promise<string> {
  if (!isTauriApp()) {
    const base = opts.sessionWorkspacePath?.trim() || DEFAULT_WORKSPACE_PATH;
    return base;
  }
  const { invoke } = await import("@tauri-apps/api/core");

  if (opts.sessionProjectId) {
    const project = opts.projects.find((p) => p.id === opts.sessionProjectId);
    const raw = project?.path?.trim();
    if (raw) {
      return invoke<string>("ensure_project_directory", { path: raw });
    }
  }

  const session = opts.sessionWorkspacePath?.trim();
  if (session) {
    return invoke<string>("ensure_project_directory", { path: session });
  }

  return invoke<string>("ensure_default_workspace");
}

export async function ensureChatWorkspaceDirectory(
  parentWorkspace: string,
  chatId: string,
): Promise<string> {
  const folderId = sanitizeChatFolderId(chatId);
  if (!isTauriApp()) {
    const base = parentWorkspace.trim() || DEFAULT_WORKSPACE_PATH;
    return `${base.replace(/\/$/, "")}/chats/${folderId}`;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("ensure_chat_workspace_directory", {
    parentWorkspace,
    chatId: folderId,
  });
}

export async function resolveChatWorkspacePath(
  chat: Chat,
  projects: Project[],
): Promise<string | null> {
  const existing = chat.workspacePath?.trim();
  if (existing) return existing;

  const parent = await ensureParentWorkspacePath({
    sessionWorkspacePath: null,
    sessionProjectId: chat.projectId ?? null,
    projects,
  });

  return ensureChatWorkspaceDirectory(parent, chat.id);
}