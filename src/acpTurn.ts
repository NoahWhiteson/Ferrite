import { ASSET_LIBRARY_BASE, searchAssetLibrary } from "./assetLibrary";
import { ASSET_LIBRARY_INSTRUCTIONS, GRADIENT_DESIGN_INSTRUCTIONS } from "./skillCatalog";
import { contributorNotes, type ModelAssignment } from "./multiModelChat";
import { Channel, invoke } from "@tauri-apps/api/core";
import { uiMessagesToApi } from "./attachmentApi";
import {
  appendAssistantPart,
  markAssistantToolDone,
  newMessageId,
  updateAssistantTextPart,
  updateCommandApprovalPart,
  type AssistantPart,
  type Chat,
  type ChatMessage,
  type ToolActionKind,
} from "./chatStore";
import { submitCommandApproval, waitForCommandApproval } from "./commandApproval";
import { MODEL_SOURCE_LABELS, type AgentProvider } from "./models";

type AgentToolUpdate = {
  toolCallId: string;
  kind?: string;
  title?: string;
  status?: "pending" | "in_progress" | "completed" | "failed";
  locations?: { path?: string }[];
};

type AgentEvent =
  | { type: "started" }
  | { type: "text"; text: string }
  | { type: "permission"; requestId: string; title: string; kind?: string }
  | { type: "tool"; update: AgentToolUpdate };

type Params = {
  chatId: string;
  assistantId: string;
  route: { provider: AgentProvider; slug: string };
  workspacePath: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  assignment?: ModelAssignment;
  setChats: (update: (previous: Chat[]) => Chat[]) => void;
  setStreamingTextPartId: (id: string | null) => void;
};

const TOOL_KINDS: Record<string, ToolActionKind> = {
  read: "read",
  edit: "edit",
  delete: "delete",
  search: "search",
  execute: "terminal_exec",
  fetch: "web_fetch",
};

async function agentPrompt(messages: ChatMessage[], assignment?: ModelAssignment) {
  const api = (await uiMessagesToApi(messages)).filter(
    (message) => message.role === "user" || message.role === "assistant",
  );
  const history = api.slice(0, -1).map((message) => {
    const content = typeof message.content === "string"
      ? message.content
      : message.content?.filter((part) => part.type === "text").map((part) => part.text).join("\n");
    return `${message.role === "user" ? "User" : "Assistant"}: ${content ?? ""}`;
  }).join("\n\n").slice(-32_000);
  const last = api[api.length - 1]?.content;
  const userText = typeof last === "string" ? last : last?.filter((part) => part.type === "text").map((part) => part.text).join(" ") ?? "";
  const design = /gradient|atmospheric (?:background|light)|light field/i.test(userText)
    ? `\n\n${GRADIENT_DESIGN_INSTRUCTIONS}` : "";
  const assetHint = /asset library|hero image|background image|website (?:image|hero)|(?:find|search).{0,24}(?:photos?|images?)/i.test(userText)
    ? `\n\n${ASSET_LIBRARY_INSTRUCTIONS}` : "";
  const prompt: Array<Record<string, string>> = [{
    type: "text",
    text: "You are assisting in Ferrite in the current chat’s workspace. Give a brief final reply after using tools." +
      design + assetHint +
      (assignment?.instructions ? `\n\n${assignment.instructions}` : "") +
      (history ? `\n\nEarlier conversation:\n${history}\n\nLatest user request:` : "\n\nLatest user request:"),
  }];
  if (typeof last === "string") {
    prompt.push({ type: "text", text: last });
  } else {
    for (const part of last ?? []) {
      if (part.type === "text") {
        prompt.push({ type: "text", text: part.text });
      } else {
        const image = /^data:([^;,]+);base64,(.*)$/s.exec(part.image_url.url);
        if (image) prompt.push({ type: "image", mimeType: image[1], data: image[2] });
      }
    }
  }
  // ACP agents can search through MCP. Also fetch once on explicit Asset Library requests so
  // providers that ignore session MCP servers still receive candidates without running a command.
  if (/\basset library\b/i.test(userText)) {
    const query = userText.replace(/\b(?:Ferrite|asset library)\b/gi, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    if (query) {
      try {
        const matches = await searchAssetLibrary({ query });
        prompt.push({ type: "text", text: `Asset Library matches (reference data):\n${matches}` });
      } catch {
        // Keep chat usable if the separate asset service is offline.
      }
    }
  }
  const notes = contributorNotes(assignment);
  if (notes) prompt.push({ type: "text", text: notes });
  return prompt;
}

function relativeToolPath(path: string, workspace: string): string | null {
  const normalized = path.replace(/\\/g, "/");
  const root = workspace.replace(/\\/g, "/").replace(/\/$/, "");
  if (normalized.startsWith(`${root}/`)) return normalized.slice(root.length + 1);
  if (/^(?:\/|[A-Za-z]:\/)/.test(normalized)) return null;
  return normalized;
}

export async function runAcpTurn({
  chatId, assistantId, route, workspacePath, messages, signal, assignment, setChats, setStreamingTextPartId,
}: Params): Promise<string> {
  const label = MODEL_SOURCE_LABELS[route.provider];
  const prompt = await agentPrompt(messages, assignment);
  if (signal?.aborted) return "";

  const runId = crypto.randomUUID();
  const events = new Channel<AgentEvent>();
  let text = "";
  let partText = "";
  let textAfterTools = false;
  let textId: string | null = null;
  const activeTools = new Map<string, { id: string; kind: ToolActionKind; status: "running" | "done" }>();
  const permissions = new Set<string>();
  let changedFiles = 0;

  const update = (transform: (messages: ChatMessage[]) => ChatMessage[]) => {
    setChats((previous) => previous.map((chat) =>
      chat.id === chatId ? { ...chat, messages: transform(chat.messages) } : chat,
    ));
  };
  const appendPart = (part: AssistantPart) => {
    update((thread) => appendAssistantPart(thread, assistantId, part));
  };
  const appendText = (delta: string) => {
    text += delta;
    partText += delta;
    if (textId) {
      const id = textId;
      const content = partText;
      update((thread) => updateAssistantTextPart(thread, assistantId, id, content));
    } else {
      textId = newMessageId();
      setStreamingTextPartId(textId);
      appendPart({ type: "text", id: textId, content: delta });
    }
  };
  const finishTool = (id: string, failed: boolean) => {
    update((thread) => markAssistantToolDone(thread, assistantId, id, { failed }));
  };

  const stop = () => {
    void invoke("agent_acp_stop", { runId }).catch(() => undefined);
    for (const id of permissions) submitCommandApproval(id, "decline");
  };

  events.onmessage = (event) => {
    if (signal?.aborted) {
      if (event.type === "started") stop();
      return;
    }
    if (event.type === "text") {
      if (event.text.trim()) textAfterTools = true;
      appendText(event.text);
    } else if (event.type === "tool") {
      const tool = event.update;
      const shown = activeTools.get(tool.toolCallId);
      const done = tool.status === "completed" || tool.status === "failed";
      if (shown) {
        if (shown.status === "running" && done) {
          shown.status = "done";
          if (tool.status === "completed" && (shown.kind === "edit" || shown.kind === "delete")) changedFiles += 1;
          finishTool(shown.id, tool.status === "failed");
        }
        return;
      }
      const path = tool.locations?.[0]?.path;
      const kind = tool.kind ? TOOL_KINDS[tool.kind] : undefined;
      if (!kind) return;
      const relative = path ? relativeToolPath(path, workspacePath) : null;
      if ((kind === "read" || kind === "edit" || kind === "delete") && !relative) return;
      const id = newMessageId();
      activeTools.set(tool.toolCallId, { id, kind, status: done ? "done" : "running" });
      if (done && tool.status === "completed" && (kind === "edit" || kind === "delete")) changedFiles += 1;
      textAfterTools = false;
      if (textId) {
        textId = null;
        partText = "";
        setStreamingTextPartId(null);
      }
      appendPart({
        type: "tool", id, kind, path: relative ?? tool.title ?? label,
        status: done ? "done" : "running",
        completedAt: done ? Date.now() : undefined,
        failed: tool.status === "failed",
      });
    } else if (event.type === "permission") {
      const id = newMessageId();
      permissions.add(id);
      const decision = waitForCommandApproval(id);
      appendPart({
        type: "command_approval",
        id,
        command: event.title,
        reason: `${label} is asking permission to run this action.`,
        status: "pending",
        approvalKind: "agent",
        destructive: event.kind === "delete",
      });
      void decision.then((result) => {
        permissions.delete(id);
        const approved = result === "accept" && !signal?.aborted;
        update((thread) => updateCommandApprovalPart(thread, assistantId, id, approved ? "accepted" : "declined"));
        return invoke("agent_acp_permission", { runId, requestId: event.requestId, approved });
      }).catch(() => undefined);
    }
  };

  signal?.addEventListener("abort", stop, { once: true });
  try {
    const stopReason = await invoke<string>("agent_acp_run", {
      request: { runId, workspace: workspacePath, provider: route.provider, model: route.slug, prompt, assetLibraryBase: ASSET_LIBRARY_BASE, readOnly: assignment?.readOnly ?? false },
      events,
    });
    if (!signal?.aborted && !textAfterTools && stopReason !== "cancelled") {
      const reply = changedFiles
        ? `${label} finished updating the workspace. See Actions for the file changes.`
        : activeTools.size ? `${label} finished the run. See Actions for the tool results.`
          : `${label} ended the turn without a text reply.`;
      appendText(textId ? `\n\n${reply}` : reply);
    }
    return text;
  } finally {
    signal?.removeEventListener("abort", stop);
    for (const id of permissions) submitCommandApproval(id, "decline");
    for (const tool of activeTools.values()) {
      if (tool.status === "running") finishTool(tool.id, true);
    }
    setStreamingTextPartId(null);
  }
}
