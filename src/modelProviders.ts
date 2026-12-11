import type { ModelProvider } from "./models";

const STORAGE_KEY = "ade-model-providers";

export type ProviderConnectionMode = "subscription" | "api";

export type SubscriptionStatus = "disconnected" | "pending" | "connected";

export type ProviderOAuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  idToken?: string;
  accountId?: string;
  planType?: string;
  clientId?: string;
  scopes?: string[];
  planUsage?: boolean;
};

export type ProviderOAuthSource = "oauth" | "claude_code" | null;

export type ProviderAccount = {
  mode: ProviderConnectionMode;
  subscriptionStatus: SubscriptionStatus;
  apiKey: string;
  linkedLabel: string;
  oauth: ProviderOAuthTokens | null;
  oauthSource: ProviderOAuthSource;
};

export type ProviderId = ModelProvider;

export type ProviderConfig = {
  id: ProviderId;
  name: string;
  subtitle: string;
  supportsSubscription: boolean;
  subscriptionUrl: string;
  apiKeyUrl: string;
  subscriptionHelp: string;
};

export const PROVIDER_CONFIGS: ProviderConfig[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    subtitle: "Claude models",
    supportsSubscription: true,
    subscriptionUrl: "https://claude.ai/login",
    apiKeyUrl: "https://console.anthropic.com/settings/keys",
    subscriptionHelp: "Import your Claude Code login, or use an API key.",
  },
  {
    id: "openai",
    name: "OpenAI",
    subtitle: "GPT · Codex",
    supportsSubscription: true,
    subscriptionUrl: "https://chatgpt.com/auth/login",
    apiKeyUrl: "https://platform.openai.com/api-keys",
    subscriptionHelp:
      "Sign in with the same OAuth flow as Codex CLI — plan limits and chat usage work in-app.",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    subtitle: "API only",
    supportsSubscription: false,
    subscriptionUrl: "https://platform.deepseek.com/",
    apiKeyUrl: "https://platform.deepseek.com/api_keys",
    subscriptionHelp: "API key from DeepSeek.",
  },
  {
    id: "google",
    name: "Google",
    subtitle: "Gemini · API key",
    supportsSubscription: false,
    subscriptionUrl: "https://aistudio.google.com/apikey",
    apiKeyUrl: "https://aistudio.google.com/apikey",
    subscriptionHelp: "Create a Gemini API key in Google AI Studio.",
  },
];

const DEFAULT_ACCOUNT: ProviderAccount = {
  mode: "subscription",
  subscriptionStatus: "disconnected",
  apiKey: "",
  linkedLabel: "",
  oauth: null,
  oauthSource: null,
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function defaultAccounts(): Record<ProviderId, ProviderAccount> {
  return {
    anthropic: {
      ...DEFAULT_ACCOUNT,
      mode: "subscription",
    },
    openai: {
      ...DEFAULT_ACCOUNT,
      mode: "subscription",
    },
    deepseek: {
      ...DEFAULT_ACCOUNT,
      mode: "api",
      subscriptionStatus: "disconnected",
    },
    google: {
      ...DEFAULT_ACCOUNT,
      mode: "api",
      subscriptionStatus: "disconnected",
    },
  };
}

let cachedSnapshot: Record<ProviderId, ProviderAccount> = loadFromStorage();

function loadFromStorage(): Record<ProviderId, ProviderAccount> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const base = defaultAccounts();
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<
      Record<ProviderId, Partial<ProviderAccount>>
    >;
    for (const id of Object.keys(base) as ProviderId[]) {
      const partial = parsed[id];
      if (!partial) continue;
      base[id] = {
        ...base[id],
        ...partial,
        mode:
          partial.mode === "api" || partial.mode === "subscription"
            ? partial.mode
            : base[id].mode,
        subscriptionStatus:
          partial.subscriptionStatus === "connected" ||
          partial.subscriptionStatus === "pending" ||
          partial.subscriptionStatus === "disconnected"
            ? partial.subscriptionStatus
            : base[id].subscriptionStatus,
        apiKey: typeof partial.apiKey === "string" ? partial.apiKey : "",
        linkedLabel:
          typeof partial.linkedLabel === "string" ? partial.linkedLabel : "",
        oauth:
          partial.oauth &&
          typeof partial.oauth.accessToken === "string" &&
          typeof partial.oauth.expiresAt === "number"
            ? {
                accessToken: partial.oauth.accessToken,
                refreshToken:
                  typeof partial.oauth.refreshToken === "string"
                    ? partial.oauth.refreshToken
                    : "",
                expiresAt: partial.oauth.expiresAt,
                idToken:
                  typeof partial.oauth.idToken === "string"
                    ? partial.oauth.idToken
                    : undefined,
                accountId:
                  typeof partial.oauth.accountId === "string"
                    ? partial.oauth.accountId
                    : undefined,
                planType:
                  typeof partial.oauth.planType === "string"
                    ? partial.oauth.planType
                    : undefined,
                clientId:
                  typeof partial.oauth.clientId === "string"
                    ? partial.oauth.clientId
                    : undefined,
                scopes: Array.isArray(partial.oauth.scopes)
                  ? partial.oauth.scopes.filter((s) => typeof s === "string")
                  : undefined,
                planUsage:
                  typeof partial.oauth.planUsage === "boolean"
                    ? partial.oauth.planUsage
                    : undefined,
              }
            : null,
        oauthSource:
          partial.oauthSource === "oauth" ||
          partial.oauthSource === "claude_code"
            ? partial.oauthSource
            : base[id].oauthSource,
      };
    }
    for (const apiOnly of ["deepseek", "google"] as const) {
      if (!PROVIDER_CONFIGS.find((c) => c.id === apiOnly)?.supportsSubscription) {
        base[apiOnly].mode = "api";
      }
    }
    return base;
  } catch {
    return defaultAccounts();
  }
}

export function subscribeModelProviders(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getModelProvidersSnapshot(): Record<ProviderId, ProviderAccount> {
  return cachedSnapshot;
}

export function getProviderAccount(id: ProviderId): ProviderAccount {
  return { ...cachedSnapshot[id] };
}

export function saveProviderAccounts(accounts: Record<ProviderId, ProviderAccount>) {
  cachedSnapshot = {
    anthropic: { ...accounts.anthropic },
    openai: { ...accounts.openai },
    deepseek: { ...accounts.deepseek },
    google: { ...accounts.google },
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedSnapshot));
  notify();
}

export function patchProviderAccount(
  id: ProviderId,
  partial: Partial<ProviderAccount>,
) {
  saveProviderAccounts({
    ...cachedSnapshot,
    [id]: { ...cachedSnapshot[id], ...partial },
  });
}

function oauthValid(oauth: ProviderOAuthTokens | null): boolean {
  if (!oauth?.accessToken) return false;
  if (!oauth.expiresAt) return true;
  return oauth.expiresAt > Date.now() + 60_000;
}

export function isProviderReady(id: ProviderId): boolean {
  const acct = cachedSnapshot[id];
  if (acct.mode === "api") return acct.apiKey.trim().length > 0;
  if (oauthValid(acct.oauth)) return true;
  return acct.subscriptionStatus === "connected";
}

export function providerStatusLabel(id: ProviderId): string {
  const acct = cachedSnapshot[id];
  if (acct.mode === "api") {
    return acct.apiKey.trim() ? "API key saved" : "API key required";
  }
  if (acct.oauth?.accessToken) {
    return oauthValid(acct.oauth)
      ? acct.linkedLabel || "ChatGPT linked"
      : "Session expired — sign in again";
  }
  if (acct.subscriptionStatus === "connected") {
    return acct.linkedLabel || "Subscription linked";
  }
  if (acct.subscriptionStatus === "pending") return "Waiting for OAuth…";
  return "Not connected";
}

export async function openExternalUrl(url: string) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}