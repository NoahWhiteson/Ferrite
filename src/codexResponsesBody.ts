import type { ApiChatMessage, ApiUserContent } from "./modelApi";
import type { OpenAiTool } from "./openaiToolSchemas";

/** OpenAI strict tools: every key in `properties` must appear in `required`. */
function normalizeStrictJsonSchema(
  parameters: Record<string, unknown>,
): Record<string, unknown> {
  const props = parameters.properties;
  if (!props || typeof props !== "object" || Array.isArray(props)) {
    return {
      ...parameters,
      type: parameters.type ?? "object",
      additionalProperties: parameters.additionalProperties ?? false,
    };
  }
  const propKeys = Object.keys(props as Record<string, unknown>);
  const existing = Array.isArray(parameters.required)
    ? (parameters.required as string[]).filter((k) => typeof k === "string")
    : [];
  const required = [...new Set([...existing, ...propKeys])];
  return {
    ...parameters,
    type: parameters.type ?? "object",
    required,
    additionalProperties: parameters.additionalProperties ?? false,
  };
}

/** Chat Completions `tools` → Responses / Codex backend shape (`name` at top level). */
export function responsesToolsFromOpenAi(tools: OpenAiTool[]): Record<string, unknown>[] {
  return tools.map((tool) => ({
    type: "function",
    name: tool.function.name,
    description: tool.function.description,
    parameters: normalizeStrictJsonSchema(tool.function.parameters),
    strict: true,
  }));
}

function userContentToInput(content: ApiUserContent): string | unknown[] {
  if (typeof content === "string") return content;
  const parts: unknown[] = [];
  for (const part of content) {
    if (part.type === "text") {
      parts.push({ type: "input_text", text: part.text });
    } else if (part.type === "image_url") {
      parts.push({
        type: "input_image",
        image_url: part.image_url.url,
      });
    }
  }
  return parts.length ? parts : "";
}

export function buildCodexResponsesBody(params: {
  model: string;
  messages: ApiChatMessage[];
  tools?: OpenAiTool[];
  stream: boolean;
  maxOutputTokens?: number;
}): Record<string, unknown> {
  const systemParts: string[] = [];
  const input: unknown[] = [];

  for (const msg of params.messages) {
    if (msg.role === "system") {
      systemParts.push(msg.content);
      continue;
    }
    if (msg.role === "user") {
      input.push({
        role: "user",
        content: userContentToInput(msg.content),
      });
      continue;
    }
    if (msg.role === "assistant") {
      if (msg.tool_calls?.length) {
        for (const tc of msg.tool_calls) {
          input.push({
            type: "function_call",
            call_id: tc.id,
            name: tc.function.name,
            arguments: tc.function.arguments,
          });
        }
      } else if (msg.content) {
        input.push({
          role: "assistant",
          content: msg.content,
        });
      }
      continue;
    }
    if (msg.role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: msg.tool_call_id,
        output: msg.content,
      });
    }
  }

  const body: Record<string, unknown> = {
    model: params.model,
    input,
    store: false,
    stream: params.stream,
  };
  const instructions = systemParts.join("\n\n").trim();
  if (instructions) body.instructions = instructions;
  if (params.tools?.length) {
    body.tools = responsesToolsFromOpenAi(params.tools);
  }
  if (params.maxOutputTokens) body.max_output_tokens = params.maxOutputTokens;
  return body;
}