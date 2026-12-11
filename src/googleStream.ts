import type { ApiChatMessage } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";
import {
  streamChatCompletions,
  type ChatCompletionsStreamResult,
  type StreamToolCallAccum,
} from "./chatCompletionsStream";

export const GOOGLE_OPENAI_CHAT_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export type { StreamToolCallAccum };
export type GoogleStreamResult = ChatCompletionsStreamResult;

export async function streamGoogleChat(params: {
  apiKey: string;
  model: string;
  messages: ApiChatMessage[];
  tools: OpenAiTool[];
  signal?: AbortSignal;
  onTextDelta: (text: string) => void;
  onToolCallsUpdate?: (toolCalls: StreamToolCallAccum[]) => void;
}): Promise<GoogleStreamResult> {
  return streamChatCompletions({
    url: GOOGLE_OPENAI_CHAT_URL,
    headers: { Authorization: `Bearer ${params.apiKey}` },
    model: params.model,
    messages: params.messages,
    tools: params.tools,
    signal: params.signal,
    onTextDelta: params.onTextDelta,
    onToolCallsUpdate: params.onToolCallsUpdate,
    providerLabel: "Google Gemini",
  });
}