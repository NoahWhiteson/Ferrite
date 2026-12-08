import type { ModelId } from "./models";
import { getModel } from "./models";
import {
  getProviderAccount,
  isProviderReady,
  type ProviderId,
} from "./modelProviders";

export type ApiUserContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ApiUserContent = string | ApiUserContentPart[];

export type ApiChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: ApiUserContent }
  | { role: "assistant"; content?: string | null; tool_calls?: ApiToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ApiToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export function resolveApiModel(id: ModelId): string {
  switch (id) {
    case "deepseek-flash":
      return "deepseek-chat";
    case "deepseek-v4-pro":
      return "deepseek-reasoner";
    default:
      return "deepseek-chat";
  }
}

export function providerForModel(id: ModelId): ProviderId {
  return getModel(id).provider;
}

export function assertModelReady(id: ModelId): {
  provider: ProviderId;
  apiKey: string;
} {
  const provider = providerForModel(id);
  if (!isProviderReady(provider)) {
    throw new Error(
      `Connect ${provider} in Settings → Models before chatting.`,
    );
  }
  const acct = getProviderAccount(provider);
  const apiKey = acct.apiKey.trim();
  if (provider === "deepseek" || acct.mode === "api") {
    if (!apiKey) throw new Error("API key required for this provider.");
    return { provider, apiKey };
  }
  throw new Error(
    `${provider} chat over subscription is not wired in ADE yet. Use an API key or DeepSeek.`,
  );
}