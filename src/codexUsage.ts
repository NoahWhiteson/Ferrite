import { invoke } from "@tauri-apps/api/core";

export type CodexUsageSnapshot = {
  planType: string | null;
  fiveHour: {
    usedPercent: number;
    windowSeconds: number;
    resetAfterSeconds: number;
    resetAt: number;
  } | null;
  weekly: {
    usedPercent: number;
    windowSeconds: number;
    resetAfterSeconds: number;
    resetAt: number;
  } | null;
  limitReached: boolean;
};

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function formatInvokeError(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  return "Could not load ChatGPT usage";
}

export async function detectCodexCliAuth(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    return await invoke<boolean>("detect_codex_cli_auth");
  } catch {
    return false;
  }
}

export async function fetchCodexUsage(
  accessToken?: string,
  accountId?: string,
): Promise<CodexUsageSnapshot> {
  if (!isTauri()) {
    throw new Error("Usage limits require the Ferrite app.");
  }
  const req = invoke<CodexUsageSnapshot>("fetch_codex_usage", {
    accessToken: accessToken?.trim() ? accessToken : null,
    accountId: accountId?.trim() ? accountId : null,
  });
  const timeout = new Promise<never>((_, reject) => {
    window.setTimeout(
      () => reject(new Error("ChatGPT usage timed out after 22s.")),
      22_000,
    );
  });
  try {
    return await Promise.race([req, timeout]);
  } catch (e) {
    throw new Error(formatInvokeError(e));
  }
}