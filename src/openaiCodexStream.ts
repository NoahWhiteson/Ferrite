import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { buildCodexResponsesBody } from "./codexResponsesBody";
import type { ApiChatMessage } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";
import type { ChatCompletionsStreamResult } from "./chatCompletionsStream";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function streamOpenAiCodexChat(params: {
  accessToken: string;
  accountId: string;
  model: string;
  messages: ApiChatMessage[];
  tools: OpenAiTool[];
  signal?: AbortSignal;
  onTextDelta: (text: string) => void;
  onWritePlanToolDelta?: (argsJson: string) => void;
}): Promise<ChatCompletionsStreamResult> {
  if (!isTauri()) {
    throw new Error("ChatGPT subscription chat requires the Ferrite desktop app.");
  }

  const streamId = crypto.randomUUID();
  const eventName = `codex-stream-${streamId}`;
  let unlisten: UnlistenFn | null = null;

  const body = buildCodexResponsesBody({
    model: params.model,
    messages: params.messages,
    tools: params.tools,
    stream: true,
    maxOutputTokens: 1400,
  });

  const onAbort = () => {
    void invoke("codex_chat_cancel", { streamId }).catch(() => undefined);
  };
  params.signal?.addEventListener("abort", onAbort);

  try {
    unlisten = await listen<{
      streamId?: string;
      delta?: string;
      message?: string;
      toolName?: string;
      toolArguments?: string;
    }>(eventName, (ev) => {
      if (params.signal?.aborted) return;
      const payload = ev.payload;
      if (payload.toolName === "write_plan" && payload.toolArguments != null) {
        params.onWritePlanToolDelta?.(payload.toolArguments);
      } else if (payload.delta) {
        params.onTextDelta(payload.delta);
      }
    });

    const result = await invoke<{
      content: string;
      toolCalls: Array<{ id: string; name: string; arguments: string }>;
      finishReason: string | null;
    }>("codex_chat_stream", {
      streamId,
      accessToken: params.accessToken,
      accountId: params.accountId,
      body,
    });

    return {
      content: result.content,
      toolCalls: result.toolCalls ?? [],
      finishReason: result.finishReason,
    };
  } finally {
    params.signal?.removeEventListener("abort", onAbort);
    unlisten?.();
  }
}

export async function codexResponsesComplete(params: {
  accessToken: string;
  accountId: string;
  model: string;
  messages: ApiChatMessage[];
  maxOutputTokens?: number;
  signal?: AbortSignal;
}): Promise<string> {
  if (!isTauri()) {
    throw new Error("ChatGPT subscription requires the Ferrite desktop app.");
  }

  const streamId = crypto.randomUUID();
  const body = buildCodexResponsesBody({
    model: params.model,
    messages: params.messages,
    stream: false,
    maxOutputTokens: params.maxOutputTokens ?? 80,
  });

  const result = await invoke<{ content: string }>("codex_chat_stream", {
    streamId,
    accessToken: params.accessToken,
    accountId: params.accountId,
    body,
  });

  return result.content ?? "";
}