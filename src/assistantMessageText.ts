import type { ChatAssistantMessage, ChatMessage } from "./chatStore";

export function assistantMessagePlainText(
  message: ChatAssistantMessage,
): string {
  return (message.parts ?? [])
    .filter((p) => p.type === "text")
    .map((p) => p.content)
    .join("\n\n")
    .trim();
}

export function assistantMessageHasBody(
  message: ChatAssistantMessage,
): boolean {
  if (assistantMessagePlainText(message).length > 0) return true;
  if ((message.archivedTools?.length ?? 0) > 0) return true;
  return (message.parts ?? []).some(
    (p) => p.type !== "text" || p.content.trim().length > 0,
  );
}

export function userMessageBeforeAssistant(
  messages: ChatMessage[],
  assistantMessageId: string,
): Extract<ChatMessage, { role: "user" }> | null {
  const idx = messages.findIndex((m) => m.id === assistantMessageId);
  if (idx <= 0) return null;
  for (let i = idx - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return m;
  }
  return null;
}