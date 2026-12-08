import { invoke } from "@tauri-apps/api/core";
import { openExternalUrl } from "./modelProviders";
import { saveCodexOAuthToProvider, type CodexOAuthTokens } from "./openaiOAuth";

export type DeviceAuthBegin = {
  userCode: string;
  deviceAuthId: string;
  intervalSecs: number;
  verifyUrl: string;
};

export async function beginOpenAiDeviceAuth(): Promise<DeviceAuthBegin> {
  return invoke<DeviceAuthBegin>("openai_device_auth_begin");
}

export async function finishOpenAiDeviceAuth(
  deviceAuthId: string,
  userCode: string,
): Promise<void> {
  const out = await invoke<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    idToken?: string;
    accountId?: string;
    planType?: string;
  }>("openai_device_auth_finish", { deviceAuthId, userCode });

  const tokens: CodexOAuthTokens = {
    accessToken: out.accessToken,
    refreshToken: out.refreshToken,
    expiresIn: out.expiresIn,
    idToken: out.idToken,
    accountId: out.accountId,
    planType: out.planType,
  };
  saveCodexOAuthToProvider(tokens);
}

export async function openDeviceVerificationUrl(url: string) {
  await openExternalUrl(url);
}