import type { CodexUsageSnapshot } from "./codexUsage";
import { fetchCodexUsage } from "./codexUsage";
import { ensureOpenAiChatGptSession, hasOpenAiChatGptLink } from "./openaiSession";

const STORAGE_KEY = "ade-codex-usage-cache";
const CACHE_VERSION = 1;

type UsageWindow = NonNullable<CodexUsageSnapshot["fiveHour"]>;

type CachedCodexUsage = {
  version: number;
  accountId: string | null;
  fetchedAt: number;
  snapshot: CodexUsageSnapshot;
};

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function normalizeAccountId(accountId?: string | null): string | null {
  const id = accountId?.trim();
  return id ? id : null;
}

function accountsMatch(stored: string | null, current: string | null): boolean {
  return stored === current;
}

function adjustWindow(w: UsageWindow, fetchedAt: number): UsageWindow {
  let resetAfterSeconds = w.resetAfterSeconds;
  if (w.resetAt > 0) {
    resetAfterSeconds = Math.max(0, Math.floor((w.resetAt - Date.now()) / 1000));
  } else {
    const elapsed = Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000));
    resetAfterSeconds = Math.max(0, resetAfterSeconds - elapsed);
  }
  return { ...w, resetAfterSeconds };
}

export function hydrateCodexUsage(
  snapshot: CodexUsageSnapshot,
  fetchedAt: number,
): CodexUsageSnapshot {
  return {
    ...snapshot,
    fiveHour: snapshot.fiveHour
      ? adjustWindow(snapshot.fiveHour, fetchedAt)
      : null,
    weekly: snapshot.weekly
      ? adjustWindow(snapshot.weekly, fetchedAt)
      : null,
  };
}

function readRaw(): CachedCodexUsage | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCodexUsage;
    if (parsed.version !== CACHE_VERSION || !parsed.snapshot) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function loadCachedCodexUsage(
  accountId?: string | null,
): CodexUsageSnapshot | null {
  const current = normalizeAccountId(accountId);
  const entry = readRaw();
  if (!entry) return null;
  if (!accountsMatch(entry.accountId, current)) return null;
  return hydrateCodexUsage(entry.snapshot, entry.fetchedAt);
}

export function saveCodexUsageCache(
  snapshot: CodexUsageSnapshot,
  accountId?: string | null,
): void {
  const payload: CachedCodexUsage = {
    version: CACHE_VERSION,
    accountId: normalizeAccountId(accountId),
    fetchedAt: Date.now(),
    snapshot,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* quota */
  }
}

export function clearCodexUsageCache(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export async function prefetchCodexUsage(): Promise<CodexUsageSnapshot | null> {
  if (!isTauri() || !hasOpenAiChatGptLink()) return null;
  try {
    const session = await ensureOpenAiChatGptSession();
    const accountId = session.accountId || undefined;
    const snap = await fetchCodexUsage(session.accessToken, accountId);
    saveCodexUsageCache(snap, accountId);
    return loadCachedCodexUsage(accountId);
  } catch {
    return loadCachedCodexUsage();
  }
}