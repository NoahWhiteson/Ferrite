import type {
  AssistantToolPart,
  ChatMessage,
  ToolActionKind,
} from "./chatStore";

export type FileEditSummaryItem = {
  path: string;
  kind: ToolActionKind;
  linesAdded: number;
  linesRemoved: number;
  editDiffIds: (string | null | undefined)[];
};

const FILE_CHANGE_KINDS = new Set<ToolActionKind>(["edit", "create", "delete"]);

export function isFileChangeKind(kind: ToolActionKind): boolean {
  return FILE_CHANGE_KINDS.has(kind);
}

type AssistantMessage = Extract<ChatMessage, { role: "assistant" }>;

function collectToolsFromAssistant(message: AssistantMessage) {
  const live = message.parts.filter(
    (p): p is AssistantToolPart => p.type === "tool",
  );
  return [...(message.archivedTools ?? []), ...live];
}

export function collectFileEditsFromAssistant(
  message: AssistantMessage,
): FileEditSummaryItem[] {
  const byPath = new Map<string, FileEditSummaryItem>();

  for (const tool of collectToolsFromAssistant(message)) {
    if (!isFileChangeKind(tool.kind) || tool.status !== "done" || tool.failed) continue;

    const prev = byPath.get(tool.path);
    byPath.set(tool.path, {
      path: tool.path,
      kind: tool.kind,
      linesAdded: (prev?.linesAdded ?? 0) + (tool.linesAdded ?? 0),
      linesRemoved: (prev?.linesRemoved ?? 0) + (tool.linesRemoved ?? 0),
      editDiffIds: [...(prev?.editDiffIds ?? []), tool.editDiffId],
    });
  }

  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function hasRunningFileEditsOnAssistant(message: AssistantMessage): boolean {
  for (const tool of collectToolsFromAssistant(message)) {
    if (!isFileChangeKind(tool.kind)) continue;
    if (tool.status === "running") return true;
  }
  return false;
}

function lastUserIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") return i;
  }
  return -1;
}

function assistantForCurrentTurn(messages: ChatMessage[]): AssistantMessage | null {
  const afterUser = messages.slice(lastUserIndex(messages) + 1);
  for (let i = afterUser.length - 1; i >= 0; i--) {
    const m = afterUser[i];
    if (m.role === "assistant") return m;
  }
  return null;
}

export type EditSummaryAnchor = {
  assistantMessageId: string;
  items: FileEditSummaryItem[];
};

/** Card on the current-turn assistant until the user sends again. */
export function resolveEditSummaryAnchor(
  messages: ChatMessage[],
  inferenceRunning: boolean,
): EditSummaryAnchor | null {
  const assistant = assistantForCurrentTurn(messages);
  if (!assistant) return null;
  if (hasRunningFileEditsOnAssistant(assistant)) return null;
  if (inferenceRunning) return null;

  const items = collectFileEditsFromAssistant(assistant);
  if (items.length === 0) return null;

  return { assistantMessageId: assistant.id, items };
}

export const EDIT_SUMMARY_PREVIEW_COUNT = 3;

export function fileEditMagnitude(item: FileEditSummaryItem): number {
  return item.linesAdded + item.linesRemoved;
}

export function sortFileEditsBySize(
  items: FileEditSummaryItem[],
): FileEditSummaryItem[] {
  return [...items].sort((a, b) => {
    const delta = fileEditMagnitude(b) - fileEditMagnitude(a);
    if (delta !== 0) return delta;
    return a.path.localeCompare(b.path);
  });
}

export function sumFileEditLines(items: FileEditSummaryItem[]): {
  added: number;
  removed: number;
} {
  let added = 0;
  let removed = 0;
  for (const item of items) {
    added += item.linesAdded;
    removed += item.linesRemoved;
  }
  return { added, removed };
}
