import type { ApiChatMessage } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";
import {
  streamChatCompletions,
  type ChatCompletionsStreamResult,
  type StreamToolCallAccum,
} from "./chatCompletionsStream";

export const OPENAI_CHAT_COMPLETIONS_URL =
  "https://api.openai.com/v1/chat/completions";

export type OpenAiStreamResult = ChatCompletionsStreamResult;

export async function streamOpenAiChat(params: {
  headers: Record<string, string>;
  model: string;
  messages: ApiChatMessage[];
  tools: OpenAiTool[];
  signal?: AbortSignal;
  onTextDelta: (text: string) => void;
  onToolCallsUpdate?: (toolCalls: StreamToolCallAccum[]) => void;
}): Promise<OpenAiStreamResult> {
  return streamChatCompletions({
    url: OPENAI_CHAT_COMPLETIONS_URL,
    headers: params.headers,
    model: params.model,
    messages: params.messages,
    tools: params.tools,
    signal: params.signal,
    onTextDelta: params.onTextDelta,
    onToolCallsUpdate: params.onToolCallsUpdate,
    providerLabel: "OpenAI",
  });
}