import {
  getProviderAccount,
  patchProviderAccount,
} from "./modelProviders";
import {
  CODEX_OAUTH_CLIENT_ID,
  refreshOpenAiOAuthToken,
  openAiTokenNeedsRefresh,
  parseOpenAiMetadata,
} from "./openaiOAuth";

type OpenAiAuthClaim = {
  chatgpt_account_id?: string;
  chatgpt_plan_type?: string;
};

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

export function chatGptAccountIdFromToken(token: string): string | undefined {
  const payload = decodeJwtPayload(token);
  if (!payload) return undefined;
  const auth = payload["https://api.openai.com/auth"] as
    | OpenAiAuthClaim
    | undefined;
  return auth?.chatgpt_account_id;
}

function accountIdFromOauth(oauth: {
  accountId?: string;
  idToken?: string;
  accessToken: string;
}): string | undefined {
  return (
    oauth.accountId ??
    (oauth.idToken ? chatGptAccountIdFromToken(oauth.idToken) : undefined) ??
    chatGptAccountIdFromToken(oauth.accessToken)
  );
}

export function hasOpenAiChatGptLink(): boolean {
  const acct = getProviderAccount("openai");
  if (acct.mode !== "subscription") return false;
  if (!acct.oauth?.accessToken) return false;
  return (
    acct.subscriptionStatus === "connected" || acct.oauthSource === "oauth"
  );
}

export function repairOpenAiOAuthFromStorage(): void {
  const acct = getProviderAccount("openai");
  const oauth = acct.oauth;
  if (!oauth?.accessToken) return;

  if (oauth.clientId && oauth.clientId !== CODEX_OAUTH_CLIENT_ID) {
    patchProviderAccount("openai", {
      subscriptionStatus: "disconnected",
      linkedLabel: "",
      oauth: null,
      oauthSource: null,
    });
    return;
  }

  const accountId = accountIdFromOauth(oauth);
  if (!accountId) return;
  if (accountId === oauth.accountId && oauth.idToken) return;
  patchProviderAccount("openai", {
    oauth: { ...oauth, accountId, clientId: CODEX_OAUTH_CLIENT_ID },
  });
}

export async function ensureOpenAiChatGptSession(): Promise<{
  accessToken: string;
  accountId: string;
  planType?: string;
}> {
  const acct = getProviderAccount("openai");
  const oauth = acct.oauth;
  if (!oauth?.accessToken) {
    throw new Error("Connect ChatGPT under Models first.");
  }
  if (acct.mode !== "subscription") {
    throw new Error("Switch OpenAI to subscription mode in Models.");
  }

  let accessToken = oauth.accessToken;
  let idToken = oauth.idToken;
  let accountId = accountIdFromOauth(oauth);

  const needsRefresh =
    oauth.refreshToken && openAiTokenNeedsRefresh(oauth.expiresAt);

  if (needsRefresh) {
    const refreshed = await refreshOpenAiOAuthToken(oauth.refreshToken);
    accessToken = refreshed.access_token;
    if (refreshed.id_token) idToken = refreshed.id_token;
    const meta = parseOpenAiMetadata(refreshed.id_token, accessToken);
    accountId = meta.accountId ?? accountId;
    patchProviderAccount("openai", {
      oauth: {
        ...oauth,
        accessToken,
        idToken: refreshed.id_token ?? idToken,
        refreshToken: refreshed.refresh_token ?? oauth.refreshToken,
        expiresAt: Date.now() + Number(refreshed.expires_in || 3600) * 1000,
        accountId,
        clientId: CODEX_OAUTH_CLIENT_ID,
      },
    });
  }

  if (!oauth.accountId || (idToken && oauth.idToken !== idToken) || (accountId && accountId !== oauth.accountId)) {
    patchProviderAccount("openai", {
      oauth: { ...getProviderAccount("openai").oauth!, accountId, idToken },
    });
  }

  return {
    accessToken,
    accountId: accountId ?? "",
    planType: oauth.planType,
  };
}