import { invoke } from "@tauri-apps/api/core";
import { buildCodexResponsesBody } from "./codexResponsesBody";
import { searchGateCodexModel } from "./codexModels";
import { ensureOpenAiChatGptSession, hasOpenAiChatGptLink } from "./openaiSession";
import {
  getProviderAccount,
  isProviderReady,
  type ProviderId,
} from "./modelProviders";

export const HEALTH_PING_TOKEN = "FERRITE_OK";

const HEALTH_SYSTEM = `Connectivity probe. Reply with exactly ${HEALTH_PING_TOKEN} and nothing else.`;
const HEALTH_USER = "ping";

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

export type ServiceHealthId =
  | "deepseek_chat"
  | "openai_api_chat"
  | "openai_codex_chat"
  | "openai_codex_catalog";

export type HealthStatus =
  | "idle"
  | "running"
  | "ok"
  | "fail"
  | "skipped";

export type ServiceHealthRow = {
  id: ServiceHealthId;
  label: string;
  description: string;
  status: HealthStatus;
  detail: string;
  latencyMs?: number;
  checkedAt?: number;
};

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function responseMatchesHealthPing(text: string): boolean {
  const compact = text.trim().replace(/\s+/g, "");
  return compact.includes(HEALTH_PING_TOKEN);
}

async function pingChatCompletions(params: {
  url: string;
  headers: Record<string, string>;
  model: string;
  signal?: AbortSignal;
}): Promise<string> {
  const res = await fetch(params.url, {
    method: "POST",
    signal: params.signal,
    headers: {
      "Content-Type": "application/json",
      ...params.headers,
    },
    body: JSON.stringify({
      model: params.model,
      stream: false,
      temperature: 0,
      max_tokens: 8,
      messages: [
        { role: "system", content: HEALTH_SYSTEM },
        { role: "user", content: HEALTH_USER },
      ],
    }),
  });
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${res.status}: ${body.slice(0, 220)}`);
  }
  const json = JSON.parse(body) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return json.choices?.[0]?.message?.content ?? "";
}

async function pingCodexChat(params: {
  accessToken: string;
  accountId: string;
  model: string;
  signal?: AbortSignal;
}): Promise<string> {
  if (!isTauri()) {
    throw new Error("ChatGPT subscription probes require the Ferrite app.");
  }
  const streamId = crypto.randomUUID();
  const body = buildCodexResponsesBody({
    model: params.model,
    stream: false,
    maxOutputTokens: 8,
    messages: [
      { role: "system", content: HEALTH_SYSTEM },
      { role: "user", content: HEALTH_USER },
    ],
  });
  const result = await invoke<{ content: string }>("codex_chat_stream", {
    streamId,
    accessToken: params.accessToken,
    accountId: params.accountId,
    body,
  });
  return result.content ?? "";
}

function skippedRow(
  id: ServiceHealthId,
  label: string,
  description: string,
  reason: string,
): ServiceHealthRow {
  return {
    id,
    label,
    description,
    status: "skipped",
    detail: reason,
  };
}

export function defaultServiceHealthRows(): ServiceHealthRow[] {
  return [
    {
      id: "deepseek_chat",
      label: "DeepSeek API",
      description: "Platform chat/completions (API key).",
      status: "idle",
      detail: "Not tested yet.",
    },
    {
      id: "openai_api_chat",
      label: "OpenAI Platform API",
      description: "api.openai.com chat/completions (API key mode).",
      status: "idle",
      detail: "Not tested yet.",
    },
    {
      id: "openai_codex_catalog",
      label: "ChatGPT model catalog",
      description: "Codex /models list (no completion tokens).",
      status: "idle",
      detail: "Not tested yet.",
    },
    {
      id: "openai_codex_chat",
      label: "ChatGPT plan (Codex)",
      description: "Subscription inference via Codex backend.",
      status: "idle",
      detail: "Not tested yet.",
    },
  ];
}

async function checkDeepSeek(signal?: AbortSignal): Promise<ServiceHealthRow> {
  const meta = defaultServiceHealthRows().find((r) => r.id === "deepseek_chat")!;
  if (!isProviderReady("deepseek")) {
    return skippedRow(
      "deepseek_chat",
      meta.label,
      meta.description,
      "Add a DeepSeek API key under Models.",
    );
  }
  const key = getProviderAccount("deepseek").apiKey.trim();
  const start = performance.now();
  const text = await pingChatCompletions({
    url: DEEPSEEK_URL,
    headers: { Authorization: `Bearer ${key}` },
    model: "deepseek-chat",
    signal,
  });
  const latencyMs = Math.round(performance.now() - start);
  if (!responseMatchesHealthPing(text)) {
    return {
      ...meta,
      status: "fail",
      detail: `Unexpected reply: ${text.trim().slice(0, 80) || "(empty)"}`,
      latencyMs,
      checkedAt: Date.now(),
    };
  }
  return {
    ...meta,
    status: "ok",
    detail: `${HEALTH_PING_TOKEN} · ${latencyMs}ms`,
    latencyMs,
    checkedAt: Date.now(),
  };
}

async function checkOpenAiApi(signal?: AbortSignal): Promise<ServiceHealthRow> {
  const meta = defaultServiceHealthRows().find((r) => r.id === "openai_api_chat")!;
  const acct = getProviderAccount("openai");
  if (acct.mode !== "api" || !acct.apiKey.trim()) {
    return skippedRow(
      "openai_api_chat",
      meta.label,
      meta.description,
      "OpenAI is not in API key mode or key is missing.",
    );
  }
  const start = performance.now();
  const text = await pingChatCompletions({
    url: OPENAI_URL,
    headers: { Authorization: `Bearer ${acct.apiKey.trim()}` },
    model: "gpt-4o-mini",
    signal,
  });
  const latencyMs = Math.round(performance.now() - start);
  if (!responseMatchesHealthPing(text)) {
    return {
      ...meta,
      status: "fail",
      detail: `Unexpected reply: ${text.trim().slice(0, 80) || "(empty)"}`,
      latencyMs,
      checkedAt: Date.now(),
    };
  }
  return {
    ...meta,
    status: "ok",
    detail: `${HEALTH_PING_TOKEN} · ${latencyMs}ms`,
    latencyMs,
    checkedAt: Date.now(),
  };
}

async function checkCodexCatalog(signal?: AbortSignal): Promise<ServiceHealthRow> {
  const meta = defaultServiceHealthRows().find(
    (r) => r.id === "openai_codex_catalog",
  )!;
  if (!hasOpenAiChatGptLink()) {
    return skippedRow(
      "openai_codex_catalog",
      meta.label,
      meta.description,
      "Sign in with ChatGPT under Models (subscription).",
    );
  }
  if (!isTauri()) {
    return skippedRow(
      "openai_codex_catalog",
      meta.label,
      meta.description,
      "Catalog probe requires the desktop app.",
    );
  }
  void signal;
  const session = await ensureOpenAiChatGptSession();
  const start = performance.now();
  const res = await invoke<{
    models: Array<{ slug: string; displayName: string }>;
  }>("fetch_codex_models", {
    accessToken: session.accessToken,
    accountId: session.accountId || null,
  });
  const latencyMs = Math.round(performance.now() - start);
  const n = res.models?.length ?? 0;
  if (n === 0) {
    return {
      ...meta,
      status: "fail",
      detail: "Catalog returned no models.",
      latencyMs,
      checkedAt: Date.now(),
    };
  }
  return {
    ...meta,
    status: "ok",
    detail: `${n} models · ${latencyMs}ms`,
    latencyMs,
    checkedAt: Date.now(),
  };
}

async function checkCodexChat(signal?: AbortSignal): Promise<ServiceHealthRow> {
  const meta = defaultServiceHealthRows().find((r) => r.id === "openai_codex_chat")!;
  const acct = getProviderAccount("openai");
  if (acct.mode === "api" && acct.apiKey.trim()) {
    return skippedRow(
      "openai_codex_chat",
      meta.label,
      meta.description,
      "OpenAI is on API key mode — switch to Subscription to use ChatGPT plan chat.",
    );
  }
  if (!hasOpenAiChatGptLink()) {
    return skippedRow(
      "openai_codex_chat",
      meta.label,
      meta.description,
      "Sign in with ChatGPT under Models.",
    );
  }
  const session = await ensureOpenAiChatGptSession();
  const model = searchGateCodexModel("gpt-6.2-sol");
  const start = performance.now();
  const text = await pingCodexChat({
    accessToken: session.accessToken,
    accountId: session.accountId,
    model,
    signal,
  });
  const latencyMs = Math.round(performance.now() - start);
  if (!responseMatchesHealthPing(text)) {
    return {
      ...meta,
      status: "fail",
      detail: `Unexpected reply: ${text.trim().slice(0, 80) || "(empty)"}`,
      latencyMs,
      checkedAt: Date.now(),
    };
  }
  return {
    ...meta,
    status: "ok",
    detail: `${HEALTH_PING_TOKEN} via ${model} · ${latencyMs}ms`,
    latencyMs,
    checkedAt: Date.now(),
  };
}

const CHECKERS: Record<
  ServiceHealthId,
  (signal?: AbortSignal) => Promise<ServiceHealthRow>
> = {
  deepseek_chat: checkDeepSeek,
  openai_api_chat: checkOpenAiApi,
  openai_codex_catalog: checkCodexCatalog,
  openai_codex_chat: checkCodexChat,
};

export async function runServiceHealthCheck(
  id: ServiceHealthId,
  signal?: AbortSignal,
): Promise<ServiceHealthRow> {
  const meta = defaultServiceHealthRows().find((r) => r.id === id);
  if (!meta) throw new Error(`Unknown service ${id}`);
  try {
    return await CHECKERS[id](signal);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ...meta,
      status: "fail",
      detail: message.slice(0, 280),
      checkedAt: Date.now(),
    };
  }
}

export async function runAllServiceHealthChecks(
  signal?: AbortSignal,
): Promise<ServiceHealthRow[]> {
  const ids = defaultServiceHealthRows().map((r) => r.id);
  const results = await Promise.all(
    ids.map((id) => runServiceHealthCheck(id, signal)),
  );
  return results;
}

export function providerLabel(id: ProviderId): string {
  if (id === "deepseek") return "DeepSeek";
  if (id === "openai") return "OpenAI";
  if (id === "google") return "Google";
  return "Anthropic";
}