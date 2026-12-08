import type { ProviderId } from "./modelProviders";
import {
  computeProviderUsage,
  FIVE_HOURS_MS,
  WEEK_MS,
  type UsageEvent,
} from "./usageLedger";

export type LimitBarModel = {
  usedPercent: number;
  resetAfterSeconds: number;
  /** Unix ms when the limit window resets */
  resetAtMs?: number;
};

const TOKEN_CAPS: Partial<
  Record<ProviderId, { fiveHour: number; weekly: number }>
> = {
  openai: { fiveHour: 2_000_000, weekly: 10_000_000 },
  anthropic: { fiveHour: 1_000_000, weekly: 5_000_000 },
};

function resetAtToMs(resetAt: number): number | undefined {
  if (!resetAt || resetAt <= 0) return undefined;
  if (resetAt > 1_000_000_000_000) return resetAt;
  return resetAt * 1000;
}

export function formatResetDate(resetAtMs: number): string {
  const d = new Date(resetAtMs);
  if (Number.isNaN(d.getTime())) return "unknown";

  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

  if (sameDay) return `today at ${time}`;
  if (isTomorrow) return `tomorrow at ${time}`;

  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function formatResetLabel(bar: {
  resetAfterSeconds: number;
  resetAtMs?: number;
}): string {
  let at = bar.resetAtMs;
  if (at == null && bar.resetAfterSeconds > 0) {
    at = Date.now() + bar.resetAfterSeconds * 1000;
  }
  if (at != null) return formatResetDate(at);

  const s = Math.max(0, Math.round(bar.resetAfterSeconds));
  if (s <= 0) return "unknown";
  return formatResetDate(Date.now() + s * 1000);
}

/** @deprecated use formatResetLabel */
export function formatResetIn(seconds: number): string {
  return formatResetLabel({ resetAfterSeconds: seconds });
}

export function planDisplayName(
  planType: string | undefined | null,
  linkedLabel?: string,
): string {
  const raw =
    planType ??
    (linkedLabel?.includes("Plus") ? "plus" : undefined) ??
    "";
  const t = raw.toLowerCase();
  if (t.includes("plus")) return "ChatGPT Plus";
  if (t.includes("pro")) return "ChatGPT Pro";
  if (t.includes("team")) return "ChatGPT Team";
  if (t.includes("enterprise")) return "ChatGPT Enterprise";
  if (t.includes("free")) return "ChatGPT Free";
  if (raw) return raw.replace(/_/g, " ");
  return "ChatGPT";
}

function rollingResetSeconds(events: UsageEvent[], windowMs: number): number {
  if (events.length === 0) return Math.floor(windowMs / 1000);
  const oldest = Math.min(...events.map((e) => e.ts));
  return Math.max(0, Math.floor((oldest + windowMs - Date.now()) / 1000));
}

function barFromTokens(
  usedTokens: number,
  cap: number,
  resetAfterSeconds: number,
): LimitBarModel {
  const usedPercent =
    cap > 0 ? Math.min(100, (usedTokens / cap) * 100) : 0;
  return {
    usedPercent,
    resetAfterSeconds,
    resetAtMs: Date.now() + resetAfterSeconds * 1000,
  };
}

export function providerLedgerLimits(
  events: UsageEvent[],
  provider: ProviderId,
): { fiveHour: LimitBarModel | null; weekly: LimitBarModel | null } {
  const caps = TOKEN_CAPS[provider];
  if (!caps) return { fiveHour: null, weekly: null };

  const row = computeProviderUsage(events, provider);
  const mine = events.filter((e) => e.provider === provider);
  const recent = mine.filter((e) => e.ts >= Date.now() - FIVE_HOURS_MS);
  const week = mine.filter((e) => e.ts >= Date.now() - WEEK_MS);

  return {
    fiveHour: barFromTokens(
      row.last5h.totalTokens,
      caps.fiveHour,
      rollingResetSeconds(recent, FIVE_HOURS_MS),
    ),
    weekly: barFromTokens(
      row.last7d.totalTokens,
      caps.weekly,
      rollingResetSeconds(week, WEEK_MS),
    ),
  };
}

export function codexWindowToBar(w: {
  usedPercent: number;
  resetAfterSeconds: number;
  resetAt: number;
}): LimitBarModel {
  const resetAfterSeconds = Math.max(0, w.resetAfterSeconds);
  let resetAtMs = resetAtToMs(w.resetAt);
  if (resetAtMs == null && resetAfterSeconds > 0) {
    resetAtMs = Date.now() + resetAfterSeconds * 1000;
  }
  return {
    usedPercent: Math.min(100, Math.max(0, w.usedPercent)),
    resetAfterSeconds,
    resetAtMs,
  };
}
