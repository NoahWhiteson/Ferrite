import { loadChatWorkspace } from "./chatWorkspace";
import type { Chat, ChatMessage } from "./chatStore";

export type ChatListEntry = {
  id: string;
  title: string;
  createdAt: number;
  messageCount: number;
  archived: boolean;
  projectId: string | null;
  isActive: boolean;
};

export type WorkspaceInfoForAgent = {
  workspaceRoot: string;
  activeChatId: string | null;
  activeChatTitle: string | null;
  chatWorkspacePath: string | null;
  projectId: string | null;
};

type ChatAgentBridge = {
  listChats: () => Chat[];
  getActiveChatId: () => string | null;
  getWorkspaceInfo: () => WorkspaceInfoForAgent;
  renameChat: (chatId: string, title: string) => void;
  deleteChat: (chatId: string) => void;
};

let bridge: ChatAgentBridge | null = null;

export function registerChatAgentBridge(next: ChatAgentBridge): void {
  bridge = next;
}

export function unregisterChatAgentBridge(): void {
  bridge = null;
}

function requireBridge(): ChatAgentBridge {
  if (!bridge) {
    throw new Error("Chat workspace is not ready.");
  }
  return bridge;
}

/** Live React state when registered; otherwise last persisted workspace (read-only). */
function listChatsSnapshot(): Chat[] {
  if (bridge) return bridge.listChats();
  return loadChatWorkspace().chats;
}

function activeChatIdSnapshot(): string | null {
  return bridge?.getActiveChatId() ?? null;
}

export function listChatsForAgent(): ChatListEntry[] {
  const active = activeChatIdSnapshot();
  return listChatsSnapshot().map((c) => ({
    id: c.id,
    title: c.title,
    createdAt: c.createdAt,
    messageCount: c.messages.length,
    archived: Boolean(c.archived),
    projectId: c.projectId ?? null,
    isActive: c.id === active,
  }));
}

export function getChatTitle(chatId: string): string | null {
  const chat = listChatsSnapshot().find((c) => c.id === chatId);
  return chat?.title ?? null;
}

function assistantTextFromMessage(msg: ChatMessage): string {
  if (msg.role !== "assistant") return "";
  return msg.parts
    .filter((p) => p.type === "text")
    .map((p) => p.content)
    .join("\n\n")
    .trim();
}

export function readChatForAgent(
  chatId: string,
  maxMessages = 40,
  maxChars = 24_000,
): string {
  const chat = listChatsSnapshot().find((c) => c.id === chatId);
  if (!chat) {
    throw new Error(`Chat not found: ${chatId}`);
  }

  const slice = chat.messages.slice(-maxMessages);
  const lines: string[] = [
    `Chat id: ${chat.id}`,
    `Title: ${chat.title}`,
    `Messages (last ${slice.length}):`,
    "",
  ];

  for (const msg of slice) {
    if (msg.role === "user") {
      lines.push(`User: ${msg.content.trim()}`);
    } else {
      const text = assistantTextFromMessage(msg);
      if (text) lines.push(`Assistant: ${text}`);
    }
    lines.push("");
  }

  let out = lines.join("\n").trim();
  if (out.length > maxChars) {
    out = `${out.slice(0, maxChars)}\n\n[truncated]`;
  }
  return out;
}

export function renameChatByAgent(chatId: string, title: string): string {
  const next = title.trim();
  if (!next) throw new Error("title is required");
  const chat = listChatsSnapshot().find((c) => c.id === chatId);
  if (!chat) throw new Error(`Chat not found: ${chatId}`);
  requireBridge().renameChat(chatId, next);
  return `Renamed chat ${chatId} to "${next}".`;
}

export function getWorkspaceInfoForAgent(): WorkspaceInfoForAgent {
  const activeId = activeChatIdSnapshot();
  const chat = activeId
    ? listChatsSnapshot().find((c) => c.id === activeId)
    : undefined;
  if (bridge) {
    return bridge.getWorkspaceInfo();
  }
  return {
    workspaceRoot: chat?.workspacePath?.trim() ?? "",
    activeChatId: activeId,
    activeChatTitle: chat?.title ?? null,
    chatWorkspacePath: chat?.workspacePath?.trim() ?? null,
    projectId: chat?.projectId ?? null,
  };
}

export function formatWorkspaceInfoForAgent(info: WorkspaceInfoForAgent): string {
  const lines = [
    `workspace_root: ${info.workspaceRoot || "(not set)"}`,
    `active_chat_id: ${info.activeChatId ?? "(none)"}`,
    `active_chat_title: ${info.activeChatTitle ?? "(none)"}`,
    `chat_folder: ${info.chatWorkspacePath ?? "(none)"}`,
    `project_id: ${info.projectId ?? "(none)"}`,
  ];
  return lines.join("\n");
}

export function searchChatsForAgent(
  query: string,
  includeArchived = false,
  maxResults = 25,
): string {
  const q = query.trim().toLowerCase();
  if (!q) throw new Error("query is required");
  const hits: Array<{ id: string; title: string; snippet: string }> = [];
  for (const chat of listChatsSnapshot()) {
    if (!includeArchived && chat.archived) continue;
    const title = chat.title.trim();
    let matched = title.toLowerCase().includes(q);
    let snippet = title;
    if (!matched) {
      for (const msg of chat.messages) {
        if (msg.role !== "user") continue;
        const text = msg.content.trim();
        if (text.toLowerCase().includes(q)) {
          matched = true;
          snippet = text.slice(0, 120);
          break;
        }
      }
    }
    if (matched) {
      hits.push({ id: chat.id, title, snippet });
    }
    if (hits.length >= maxResults) break;
  }
  if (hits.length === 0) return "No chats matched.";
  return hits
    .map((h) => `- ${h.id} — "${h.title}"\n  ${h.snippet}`)
    .join("\n");
}

export function deleteChatByAgent(chatId: string): string {
  const chat = listChatsSnapshot().find((c) => c.id === chatId);
  if (!chat) throw new Error(`Chat not found: ${chatId}`);
  requireBridge().deleteChat(chatId);
  return `Deleted chat "${chat.title}" (${chatId}).`;
}

export function cleanupChatsByAgent(chatIds: string[]): string {
  const bridge = requireBridge();
  const unique = [...new Set(chatIds.map((id) => id.trim()).filter(Boolean))];
  if (!unique.length) throw new Error("chat_ids must include at least one id");

  const titles: string[] = [];
  for (const id of unique) {
    const chat = listChatsSnapshot().find((c) => c.id === id);
    if (!chat) throw new Error(`Chat not found: ${id}`);
    titles.push(chat.title);
    bridge.deleteChat(id);
  }
  return `Deleted ${unique.length} chat(s): ${titles.map((t) => `"${t}"`).join(", ")}.`;
}