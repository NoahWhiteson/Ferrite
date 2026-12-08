import type { Chat } from "./chatStore";

const STORAGE_KEY = "ade-chat-workspace";

export type Project = {
  id: string;
  name: string;
  path: string;
  logoDataUrl?: string | null;
  createdAt: number;
};

function normalizeProject(raw: Partial<Project> & Pick<Project, "id" | "name" | "createdAt">): Project {
  return {
    id: raw.id,
    name: raw.name,
    createdAt: raw.createdAt,
    path: typeof raw.path === "string" ? raw.path : "",
    logoDataUrl:
      typeof raw.logoDataUrl === "string" ? raw.logoDataUrl : null,
  };
}

export type ChatRecord = Chat & {
  archived?: boolean;
  projectId?: string | null;
};

export type ChatWorkspace = {
  chats: ChatRecord[];
  projects: Project[];
};

export function newProjectId(): string {
  return `proj-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadChatWorkspace(): ChatWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { chats: [], projects: [] };
    const parsed = JSON.parse(raw) as Partial<ChatWorkspace>;
    return {
      chats: Array.isArray(parsed.chats) ? parsed.chats : [],
      projects: Array.isArray(parsed.projects)
        ? parsed.projects.map((p) =>
            normalizeProject(p as Project),
          )
        : [],
    };
  } catch {
    return { chats: [], projects: [] };
  }
}

export function saveChatWorkspace(workspace: ChatWorkspace) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
}