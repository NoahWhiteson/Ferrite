import type { ModelId } from "./models";
import { getModel } from "./models";
import { ensureOpenAiChatGptSession } from "./openaiSession";
import {
  getProviderAccount,
  isProviderReady,
  type ProviderId,
} from "./modelProviders";
import { OPENAI_CHAT_COMPLETIONS_URL } from "./openaiStream";
import {
  resolveCodexApiModel,
  searchGateCodexModel,
} from "./codexModels";

const DEEPSEEK_CHAT_URL = "https://api.deepseek.com/chat/completions";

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

export type ChatCompletionAuth =
  | {
      provider: ProviderId;
      transport: "chat_completions";
      url: string;
      headers: Record<string, string>;
    }
  | {
      provider: "openai";
      transport: "codex_subscription";
      accessToken: string;
      accountId: string;
    };

/** Ferrite UI model id → OpenAI Platform API model id (API key mode). */
export function resolveApiModel(id: ModelId): string {
  switch (id) {
    case "deepseek-flash":
      return "deepseek-chat";
    case "deepseek-v4-pro":
      return "deepseek-reasoner";
    case "gpt-6-luna":
      return "gpt-4o-mini";
    case "gpt-6.1-terra":
      return "gpt-4o";
    case "gpt-6.2-sol":
      return "gpt-4.1";
    case "gpt-6.2-astra":
      return "gpt-4.1";
    default:
      throw new Error(`No API mapping for model ${id}`);
  }
}

export function chatModelForAuth(id: ModelId, auth: ChatCompletionAuth): string {
  if (auth.transport === "codex_subscription") {
    return resolveCodexApiModel(id);
  }
  return resolveApiModel(id);
}

/** Small/fast model for JSON search gate on the same provider as chat. */
export function searchGateApiModel(
  id: ModelId,
  auth?: ChatCompletionAuth,
): string {
  const provider = providerForModel(id);
  if (provider === "openai") {
    if (auth?.transport === "codex_subscription") return searchGateCodexModel(id);
    return "gpt-4o-mini";
  }
  return "deepseek-chat";
}

export function providerForModel(id: ModelId): ProviderId {
  return getModel(id).provider;
}

/** Quick sync check before send (OAuth may still refresh in resolveChatCompletionAuth). */
export function assertModelReady(id: ModelId): { provider: ProviderId } {
  const provider = providerForModel(id);
  if (!isProviderReady(provider)) {
    throw new Error(
      `Connect ${provider} in Settings → Models before chatting.`,
    );
  }
  const acct = getProviderAccount(provider);
  if (provider === "deepseek") {
    if (!acct.apiKey.trim()) {
      throw new Error("API key required for this provider.");
    }
  }
  if (provider === "openai" && acct.mode === "api" && !acct.apiKey.trim()) {
    throw new Error("API key required for this provider.");
  }
  if (provider === "anthropic") {
    throw new Error(
      "Anthropic chat is not wired in Ferrite yet. Use OpenAI or DeepSeek.",
    );
  }
  return { provider };
}

export async function resolveChatCompletionAuth(
  id: ModelId,
): Promise<ChatCompletionAuth> {
  assertModelReady(id);
  const provider = providerForModel(id);
  const acct = getProviderAccount(provider);

  if (provider === "deepseek") {
    const apiKey = acct.apiKey.trim();
    return {
      provider,
      transport: "chat_completions",
      url: DEEPSEEK_CHAT_URL,
      headers: { Authorization: `Bearer ${apiKey}` },
    };
  }

  if (provider === "openai") {
    if (acct.mode === "api") {
      const apiKey = acct.apiKey.trim();
      return {
        provider,
        transport: "chat_completions",
        url: OPENAI_CHAT_COMPLETIONS_URL,
        headers: { Authorization: `Bearer ${apiKey}` },
      };
    }
    const session = await ensureOpenAiChatGptSession();
    return {
      provider: "openai",
      transport: "codex_subscription",
      accessToken: session.accessToken,
      accountId: session.accountId,
    };
  }

  throw new Error(
    `${provider} chat is not wired in Ferrite yet. Use OpenAI or DeepSeek.`,
  );
}