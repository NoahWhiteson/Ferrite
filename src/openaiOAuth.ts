import { invoke } from "@tauri-apps/api/core";
import { patchProviderAccount, openExternalUrl } from "./modelProviders";

/** Codex CLI public OAuth client — works with ChatGPT plan + /wham/usage. */
export const CODEX_OAUTH_CLIENT_ID =
  import.meta.env.VITE_OPENAI_OAUTH_CLIENT_ID ?? "app_EMoamEEZ73f0CkXaXp7hrann";

export const OPENAI_REDIRECT_URI = "http://127.0.0.1:1455/auth/callback";

const AUTH_URL = "https://auth.openai.com/oauth/authorize";
const TOKEN_URL = "https://auth.openai.com/oauth/token";
/** Codex CLI scopes — required for chatgpt.com/backend-api/codex/responses */
const SCOPES =
  "openid profile email offline_access api.connectors.read api.connectors.invoke";

const PENDING_KEY = "ade-openai-oauth-pending";
const REFRESH_MARGIN_MS = 120_000;

type PendingOAuth = {
  verifier: string;
  state: string;
};

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
};

type OpenAiAuthClaim = {
  chatgpt_account_id?: string;
  chatgpt_plan_type?: string;
};

export type CodexOAuthTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  idToken?: string;
  accountId?: string;
  planType?: string;
};

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Base64Url(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return bytesToBase64Url(new Uint8Array(hash));
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const padded = part + "=".repeat((4 - (part.length % 4)) % 4);
    return JSON.parse(
      atob(padded.replace(/-/g, "+").replace(/_/g, "/")),
    ) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function parseOpenAiMetadata(idToken?: string, accessToken?: string) {
  let accountId: string | undefined;
  let planType: string | undefined;
  let email: string | undefined;
  let name: string | undefined;

  for (const tryToken of [idToken, accessToken]) {
    if (!tryToken) continue;
    const payload = decodeJwtPayload(tryToken);
    if (!payload) continue;
    const auth = payload["https://api.openai.com/auth"] as
      | OpenAiAuthClaim
      | undefined;
    if (!accountId && auth?.chatgpt_account_id) {
      accountId = auth.chatgpt_account_id;
    }
    if (!planType && auth?.chatgpt_plan_type) {
      planType = auth.chatgpt_plan_type;
    }
    if (!email && typeof payload.email === "string") email = payload.email;
    if (!name && typeof payload.name === "string") name = payload.name;
    if (!name && typeof payload.nickname === "string") name = payload.nickname;
  }

  return { accountId, planType, email, name };
}

async function exchangeAuthorizationCode(
  code: string,
  verifier: string,
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: CODEX_OAUTH_CLIENT_ID,
    code,
    code_verifier: verifier,
    redirect_uri: OPENAI_REDIRECT_URI,
  });

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Token exchange failed (${res.status})`);
  }

  return res.json() as Promise<TokenResponse>;
}

export async function refreshOpenAiOAuthToken(refreshToken: string) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: CODEX_OAUTH_CLIENT_ID,
    refresh_token: refreshToken,
    scope: SCOPES,
  });

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Refresh failed (${res.status})`);
  }

  return res.json() as Promise<TokenResponse>;
}

export function buildCodexAuthorizeUrl(challenge: string, state: string): string {
  const url = new URL(AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", CODEX_OAUTH_CLIENT_ID);
  url.searchParams.set("redirect_uri", OPENAI_REDIRECT_URI);
  url.searchParams.set("scope", SCOPES);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("id_token_add_organizations", "true");
  url.searchParams.set("codex_cli_simplified_flow", "true");
  url.searchParams.set("originator", "codex_cli_rs");
  return url.toString();
}

function labelFromMeta(meta: ReturnType<typeof parseOpenAiMetadata>): string {
  if (meta.email && meta.planType) return `${meta.planType} · ${meta.email}`;
  if (meta.email) return meta.email;
  if (meta.planType) return `ChatGPT ${meta.planType}`;
  return "ChatGPT";
}

export function saveCodexOAuthToProvider(tokens: CodexOAuthTokens) {
  const meta = parseOpenAiMetadata(tokens.idToken, tokens.accessToken);
  const expiresAt = Date.now() + tokens.expiresIn * 1000;

  patchProviderAccount("openai", {
    subscriptionStatus: "connected",
    linkedLabel: labelFromMeta(meta),
    oauthSource: "oauth",
    oauth: {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt,
      idToken: tokens.idToken,
      accountId: tokens.accountId ?? meta.accountId,
      planType: tokens.planType ?? meta.planType,
      clientId: CODEX_OAUTH_CLIENT_ID,
      planUsage: true,
    },
  });
}

export async function connectOpenAiChatGptOAuth(): Promise<void> {
  const verifier = randomBase64Url(64);
  const challenge = await sha256Base64Url(verifier);
  const state = randomBase64Url(32);

  const pending: PendingOAuth = { verifier, state };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  patchProviderAccount("openai", { subscriptionStatus: "pending" });

  let code: string;

  if (isTauri()) {
    const authUrl = buildCodexAuthorizeUrl(challenge, state);
    const listenPromise = invoke<{ code: string }>("listen_openai_oauth_callback", {
      state,
    });
    await new Promise((r) => setTimeout(r, 100));
    await openExternalUrl(authUrl);
    const result = await listenPromise;
    code = result.code;
  } else {
    await openExternalUrl(buildCodexAuthorizeUrl(challenge, state));
    const pasted = window.prompt(
      "Paste the redirect URL after signing in:",
      "http://127.0.0.1:1455/auth/callback?code=...&state=...",
    );
    if (!pasted?.trim()) {
      patchProviderAccount("openai", { subscriptionStatus: "disconnected" });
      throw new Error("OAuth cancelled");
    }
    const url = new URL(pasted.trim());
    if (url.searchParams.get("state") !== state) throw new Error("OAuth state mismatch");
    const err = url.searchParams.get("error");
    if (err) throw new Error(err);
    const c = url.searchParams.get("code");
    if (!c) throw new Error("No authorization code in redirect URL");
    code = c;
  }

  const tokens = await exchangeAuthorizationCode(code, verifier);
  sessionStorage.removeItem(PENDING_KEY);

  const meta = parseOpenAiMetadata(tokens.id_token, tokens.access_token);
  saveCodexOAuthToProvider({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? "",
    expiresIn: Number(tokens.expires_in || 3600),
    idToken: tokens.id_token,
    accountId: meta.accountId,
    planType: meta.planType,
  });
}

export function openAiTokenNeedsRefresh(expiresAt: number): boolean {
  return expiresAt - Date.now() < REFRESH_MARGIN_MS;
}

export function disconnectOpenAiOAuth() {
  sessionStorage.removeItem(PENDING_KEY);
  import("./codexUsageCache").then(({ clearCodexUsageCache }) => {
    clearCodexUsageCache();
  });
  import("./codexModels").then(({ clearCodexModelsCache }) => {
    clearCodexModelsCache();
  });
  patchProviderAccount("openai", {
    subscriptionStatus: "disconnected",
    linkedLabel: "",
    oauth: null,
    oauthSource: null,
  });
}