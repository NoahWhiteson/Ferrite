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

type ChatAgentBridge = {
  listChats: () => Chat[];
  getActiveChatId: () => string | null;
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