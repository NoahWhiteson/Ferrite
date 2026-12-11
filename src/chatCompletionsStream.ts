import type { ApiChatMessage } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";

export type StreamToolCallAccum = {
  id: string;
  name: string;
  arguments: string;
};

export type ChatCompletionsStreamResult = {
  content: string;
  toolCalls: StreamToolCallAccum[];
  finishReason: string | null;
};

type SseChunk = {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{
        index: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string | null;
  }>;
};

export async function streamChatCompletions(params: {
  url: string;
  headers: Record<string, string>;
  model: string;
  messages: ApiChatMessage[];
  tools: OpenAiTool[];
  signal?: AbortSignal;
  onTextDelta: (text: string) => void;
  onToolCallsUpdate?: (toolCalls: StreamToolCallAccum[]) => void;
  maxTokens?: number;
  providerLabel?: string;
}): Promise<ChatCompletionsStreamResult> {
  const res = await fetch(params.url, {
    method: "POST",
    signal: params.signal,
    headers: {
      "Content-Type": "application/json",
      ...params.headers,
    },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      ...(params.tools.length ? { tools: params.tools } : {}),
      stream: true,
      max_tokens: params.maxTokens ?? 1400,
    }),
  });

  const label = params.providerLabel ?? "API";

  if (!res.ok) {
    const body = await res.text();
    if (
      res.status === 429 &&
      body.includes("insufficient_quota") &&
      params.url.includes("api.openai.com")
    ) {
      throw new Error(
        "OpenAI returned insufficient_quota on the Platform API — that is separate from your ChatGPT plan. In Settings → Models, choose Subscription and sign in with ChatGPT (or add Platform API credits).",
      );
    }
    throw new Error(
      `${label} ${res.status}: ${body.slice(0, 280) || res.statusText}`,
    );
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error("No response body");

  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const toolAcc = new Map<number, StreamToolCallAccum>();
  let finishReason: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;

      let parsed: SseChunk;
      try {
        parsed = JSON.parse(data) as SseChunk;
      } catch {
        continue;
      }

      const choice = parsed.choices?.[0];
      const delta = choice?.delta;
      if (choice?.finish_reason) finishReason = choice.finish_reason;

      if (delta?.content) {
        content += delta.content;
        params.onTextDelta(delta.content);
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const cur = toolAcc.get(tc.index) ?? {
            id: "",
            name: "",
            arguments: "",
          };
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) cur.name = tc.function.name;
          if (tc.function?.arguments) cur.arguments += tc.function.arguments;
          toolAcc.set(tc.index, cur);
        }
        if (params.onToolCallsUpdate) {
          const snapshot = [...toolAcc.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, v]) => v)
            .filter((t) => t.name || t.arguments);
          params.onToolCallsUpdate(snapshot);
        }
      }
    }
  }

  const toolCalls = [...toolAcc.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, v]) => v)
    .filter((t) => t.name);

  return { content, toolCalls, finishReason };
}
