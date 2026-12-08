import type { ToolActionKind } from "./agentToolActions";
import type { ModelId } from "./models";

export type { ToolActionKind };
export type ToolActionStatus = "running" | "done";

export type AssistantTextPart = {
  type: "text";
  id: string;
  content: string;
};

export type AssistantToolPart = {
  type: "tool";
  id: string;
  kind: ToolActionKind;
  path: string;
  status: ToolActionStatus;
  completedAt?: number;
  /** Omit from Actions timeline (e.g. approval card already archived). */
  hideFromTimeline?: boolean;
};

export type CommandApprovalStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "allow_always";

export type AssistantCommandApprovalPart = {
  type: "command_approval";
  id: string;
  command: string;
  reason: string;
  status: CommandApprovalStatus;
};

export type AssistantFollowUpOfferPart = {
  type: "follow_up_offer";
  id: string;
  question: string;
  acceptMessage: string;
};

export type AssistantPart =
  | AssistantTextPart
  | AssistantToolPart
  | AssistantCommandApprovalPart
  | AssistantFollowUpOfferPart;

export type ChatUserMessage = {
  id: string;
  role: "user";
  content: string;
};

export type ChatAssistantMessage = {
  id: string;
  role: "assistant";
  parts: AssistantPart[];
  archivedTools?: AssistantToolPart[];
};

export type ChatMessage = ChatUserMessage | ChatAssistantMessage;

export type Chat = {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  archived?: boolean;
  projectId?: string | null;
  /** Overrides project / app default for agent file tools. */
  workspacePath?: string | null;
  /** Composer / inference model for this thread. */
  modelId?: ModelId;
};

export function appendAssistantPart(
  messages: ChatMessage[],
  assistantId: string,
  part: AssistantPart,
): ChatMessage[] {
  return messages.map((m) =>
    m.role === "assistant" && m.id === assistantId
      ? { ...m, parts: [...m.parts, part] }
      : m,
  );
}

export function updateAssistantTextPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
  content: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "text" && p.id === partId ? { ...p, content } : p,
      ),
    };
  });
}

export function markAssistantToolDone(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "tool" && p.id === partId
          ? { ...p, status: "done", completedAt: Date.now() }
          : p,
      ),
    };
  });
}

export function updateCommandApprovalPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
  status: CommandApprovalStatus,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "command_approval" && p.id === partId
          ? { ...p, status }
          : p,
      ),
    };
  });
}

export function archiveAssistantCommandApproval(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    const approval = m.parts.find(
      (p): p is AssistantCommandApprovalPart =>
        p.type === "command_approval" && p.id === partId,
    );
    if (!approval || approval.status === "pending") return m;

    const path =
      approval.status === "declined"
        ? `(declined) ${approval.command}`
        : approval.command;

    const action: AssistantToolPart = {
      type: "tool",
      id: `approval-${approval.id}`,
      kind: "terminal_exec",
      path,
      status: "done",
      completedAt: Date.now(),
    };

    return {
      ...m,
      parts: m.parts.filter((p) => p.id !== partId),
      archivedTools: [...(m.archivedTools ?? []), action],
    };
  });
}

export function removeAssistantToolPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.filter((p) => p.id !== partId),
    };
  });
}

export function archiveAssistantTool(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    const tool = m.parts.find(
      (p): p is AssistantToolPart => p.type === "tool" && p.id === partId,
    );
    if (!tool) return m;
    return {
      ...m,
      parts: m.parts.filter((p) => p.id !== partId),
      archivedTools: [...(m.archivedTools ?? []), tool],
    };
  });
}

export function chatTitleFromText(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (oneLine.length <= 48) return oneLine;
  return `${oneLine.slice(0, 45)}…`;
}

export function newMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function newChatId(): string {
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}