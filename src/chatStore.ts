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
  linesAdded?: number;
  linesRemoved?: number;
  editDiffId?: string | null;
  failed?: boolean;
  /** Omit from Actions timeline (e.g. approval card already archived). */
  hideFromTimeline?: boolean;
};

export type CommandApprovalStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "allow_always";

export type ChatCleanupPreviewItem = {
  chatId: string;
  title: string;
};

export type CommandApprovalKind = "terminal" | "chat" | "agent" | "cursor";

export type AssistantCommandApprovalPart = {
  type: "command_approval";
  id: string;
  command: string;
  reason: string;
  status: CommandApprovalStatus;
  /** Batch chat delete preview for expandable list on the card. */
  chatCleanup?: ChatCleanupPreviewItem[];
  approvalKind?: CommandApprovalKind;
  /** Irreversible or high-impact (terminal, chat delete, bulk cleanup). */
  destructive?: boolean;
};

export type AssistantFollowUpOfferPart = {
  type: "follow_up_offer";
  id: string;
  question: string;
  acceptMessage: string;
};

export type PlanOfferStatus = "pending" | "accepted" | "declined";

export type AssistantPlanOfferPart = {
  type: "plan_offer";
  id: string;
  topic: string;
  reason: string;
  status: PlanOfferStatus;
};

export type PlanStatus = "writing" | "ready";

export type AssistantPlanPart = {
  type: "plan";
  id: string;
  title: string;
  emoji: string;
  markdown: string;
  status: PlanStatus;
  built?: boolean;
};

export type AssistantPart =
  | AssistantTextPart
  | AssistantToolPart
  | AssistantCommandApprovalPart
  | AssistantFollowUpOfferPart
  | AssistantPlanOfferPart
  | AssistantPlanPart;

export type ChatAttachment = {
  id: string;
  name: string;
  relativePath: string;
  kind: "inspect" | "reference";
  sizeBytes: number;
  /** Cached PDF text excerpt for thread replay */
  textExcerpt?: string;
};

export type ChatUserMessage = {
  id: string;
  role: "user";
  content: string;
  attachments?: ChatAttachment[];
};

export type ChatAssistantMessage = {
  id: string;
  role: "assistant";
  parts: AssistantPart[];
  archivedTools?: AssistantToolPart[];
  modelId?: ModelId;
  delegated?: boolean;
  contributorIndex?: number;
  /** TypeSafe Jev auto-inject or jev_context ran for this reply. */
  jevUsed?: boolean;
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
  modelIds?: ModelId[];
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

export function updateAssistantToolPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
  patch: Partial<Pick<AssistantToolPart, "path" | "status">>,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "tool" && p.id === partId ? { ...p, ...patch } : p,
      ),
    };
  });
}

export function markAssistantToolDone(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
  details?: Pick<AssistantToolPart, "linesAdded" | "linesRemoved" | "editDiffId" | "failed">,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "tool" && p.id === partId
          ? {
              ...p,
              status: "done",
              completedAt: Date.now(),
              ...details,
            }
          : p,
      ),
    };
  });
}

export function updatePlanOfferPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
  status: PlanOfferStatus,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "plan_offer" && p.id === partId ? { ...p, status } : p,
      ),
    };
  });
}

export function upsertAssistantPlanPart(
  messages: ChatMessage[],
  assistantId: string,
  planId: string,
  patch: Omit<AssistantPlanPart, "type" | "id">,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    const existing = m.parts.find(
      (p): p is AssistantPlanPart => p.type === "plan" && p.id === planId,
    );
    if (existing) {
      return {
        ...m,
        parts: m.parts.map((p) =>
          p.type === "plan" && p.id === planId
            ? { ...existing, ...patch, type: "plan", id: planId }
            : p,
        ),
      };
    }
    const part: AssistantPlanPart = {
      type: "plan",
      id: planId,
      ...patch,
    };
    return { ...m, parts: [...m.parts, part] };
  });
}

/** After the assistant turn ends, promote draft plans that have body text. */
export function finalizeAssistantPlanIfDraft(
  messages: ChatMessage[],
  assistantId: string,
  planId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) => {
        if (p.type !== "plan" || p.id !== planId) return p;
        if (p.status === "ready" || p.built) return p;
        if (!p.markdown.trim()) return p;
        return { ...p, status: "ready" as PlanStatus };
      }),
    };
  });
}

export function markAssistantPlanBuilt(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.map((p) =>
        p.type === "plan" && p.id === partId ? { ...p, built: true } : p,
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

export function archiveAssistantPlanOffer(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    const offer = m.parts.find(
      (p): p is AssistantPlanOfferPart =>
        p.type === "plan_offer" && p.id === partId,
    );
    if (!offer || offer.status === "pending") return m;

    const path =
      offer.status === "declined"
        ? `(declined) ${offer.topic}`
        : offer.topic;

    const action: AssistantToolPart = {
      type: "tool",
      id: `plan-offer-${offer.id}`,
      kind: "plan",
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

export function removeAssistantTextPart(
  messages: ChatMessage[],
  assistantId: string,
  partId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId) return m;
    return {
      ...m,
      parts: m.parts.filter(
        (p) => !(p.type === "text" && p.id === partId),
      ),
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

export function markAssistantJevUsed(
  messages: ChatMessage[],
  assistantId: string,
): ChatMessage[] {
  return messages.map((m) => {
    if (m.role !== "assistant" || m.id !== assistantId || m.jevUsed) return m;
    return { ...m, jevUsed: true };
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
