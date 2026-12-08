import { invoke } from "@tauri-apps/api/core";
import { patchProviderAccount } from "./modelProviders";

export type ClaudeCodeDetect = {
  installed: boolean;
  binaryPath: string | null;
  installKind: string | null;
  version: string | null;
  credentialsAvailable: boolean;
  subscriptionType: string | null;
  expiresAt: number | null;
};

type ClaudeCodeOAuthImport = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  subscriptionType: string | null;
  label: string;
};

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function detectClaudeCode(): Promise<ClaudeCodeDetect | null> {
  if (!isTauri()) return null;
  return invoke<ClaudeCodeDetect>("detect_claude_code");
}

export async function linkAnthropicFromClaudeCode(): Promise<void> {
  const imported = await invoke<ClaudeCodeOAuthImport>("import_claude_code_oauth");
  patchProviderAccount("anthropic", {
    mode: "subscription",
    subscriptionStatus: "connected",
    linkedLabel: imported.label,
    oauthSource: "claude_code",
    oauth: {
      accessToken: imported.accessToken,
      refreshToken: imported.refreshToken,
      expiresAt: imported.expiresAt,
    },
  });
}