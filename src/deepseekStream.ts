import type { ApiChatMessage } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";
import {
  streamChatCompletions,
  type ChatCompletionsStreamResult,
  type StreamToolCallAccum,
} from "./chatCompletionsStream";

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

export type { StreamToolCallAccum };
export type DeepseekStreamResult = ChatCompletionsStreamResult;

export async function streamDeepseekChat(params: {
  apiKey: string;
  model: string;
  messages: ApiChatMessage[];
  tools: OpenAiTool[];
  signal?: AbortSignal;
  onTextDelta: (text: string) => void;
  onToolCallsUpdate?: (toolCalls: StreamToolCallAccum[]) => void;
}): Promise<DeepseekStreamResult> {
  return streamChatCompletions({
    url: DEEPSEEK_URL,
    headers: { Authorization: `Bearer ${params.apiKey}` },
    model: params.model,
    messages: params.messages,
    tools: params.tools,
    signal: params.signal,
    onTextDelta: params.onTextDelta,
    onToolCallsUpdate: params.onToolCallsUpdate,
    providerLabel: "DeepSeek",
  });
}