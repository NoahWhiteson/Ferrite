import { invoke } from "@tauri-apps/api/core";
import { saveCodexOAuthToProvider } from "./openaiOAuth";

export async function detectCodexCliAuth(): Promise<boolean> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return false;
  }
  try {
    return await invoke<boolean>("detect_codex_cli_auth");
  } catch {
    return false;
  }
}

export async function importCodexCliAuth(): Promise<void> {
  const out = await invoke<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    idToken?: string;
    accountId?: string;
    planType?: string;
  }>("import_codex_cli_auth");

  saveCodexOAuthToProvider({
    accessToken: out.accessToken,
    refreshToken: out.refreshToken,
    expiresIn: out.expiresIn,
    idToken: out.idToken,
    accountId: out.accountId,
    planType: out.planType,
  });
}