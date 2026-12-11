const STORAGE_KEY = "ade-jev-savings";

export type JevSavingsSnapshot = {
  tokensSaved: number;
  usdSaved: number;
  runs: number;
  lastRunAt: number | null;
};

const DEFAULT: JevSavingsSnapshot = {
  tokensSaved: 0,
  usdSaved: 0,
  runs: 0,
  lastRunAt: null,
};

const listeners = new Set<() => void>();

let snapshot: JevSavingsSnapshot = load();

function load(): JevSavingsSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT };
    const parsed = JSON.parse(raw) as Partial<JevSavingsSnapshot>;
    return {
      tokensSaved: Math.max(0, Number(parsed.tokensSaved) || 0),
      usdSaved: Math.max(0, Number(parsed.usdSaved) || 0),
      runs: Math.max(0, Number(parsed.runs) || 0),
      lastRunAt:
        typeof parsed.lastRunAt === "number" ? parsed.lastRunAt : null,
    };
  } catch {
    return { ...DEFAULT };
  }
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  listeners.forEach((l) => l());
}

export function subscribeJevSavings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getJevSavingsSnapshot(): JevSavingsSnapshot {
  return { ...snapshot };
}

export function recordJevSavings(tokensSaved: number, usdSaved: number) {
  if (tokensSaved <= 0 && usdSaved <= 0) return;
  snapshot = {
    tokensSaved: snapshot.tokensSaved + Math.max(0, tokensSaved),
    usdSaved: snapshot.usdSaved + Math.max(0, usdSaved),
    runs: snapshot.runs + 1,
    lastRunAt: Date.now(),
  };
  persist();
}

/** ~$3 / 1M input tokens (blend of flagship pricing). */
export function usdFromTokens(tokens: number): number {
  return (tokens / 1_000_000) * 3;
}

export function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function formatUsd(n: number): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 0.01 ? 4 : 2,
  }).format(n);
}