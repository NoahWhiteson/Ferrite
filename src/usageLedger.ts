import { getModel, type ModelId, type ModelSource } from "./models";
import type { ProviderId } from "./modelProviders";

const STORAGE_KEY = "ade-usage-ledger";
const MAX_EVENTS = 4000;
const RETAIN_MS = 90 * 24 * 60 * 60 * 1000;

export type UsageEvent = {
  ts: number;
  provider: ModelSource;
  modelId: ModelId;
  inputTokens: number;
  outputTokens: number;
};

export type UsageTotals = {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

export type UsageSummary = {
  last5h: UsageTotals;
  averagePerRequest: number;
  averageWeeklyTokens: number;
  averageWeeklyRequests: number;
  hasData: boolean;
};

export type ProviderUsageRow = {
  provider: ProviderId;
  last5h: UsageTotals;
  last7d: UsageTotals;
  allTime: UsageTotals;
};

export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function loadEvents(): UsageEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UsageEvent[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e) =>
        e &&
        typeof e.ts === "number" &&
        typeof e.provider === "string" &&
        typeof e.modelId === "string",
    );
  } catch {
    return [];
  }
}

function persistEvents(events: UsageEvent[]) {
  const cutoff = Date.now() - RETAIN_MS;
  const trimmed = events
    .filter((e) => e.ts >= cutoff)
    .slice(-MAX_EVENTS);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  refreshCache();
  emit();
}

function estimateInputTokens(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  return Math.max(1, Math.ceil(t.length / 4));
}

export function recordChatUsage(
  modelId: ModelId,
  inputText: string,
  outputTokens = 0,
) {
  const model = getModel(modelId);
  const event: UsageEvent = {
    ts: Date.now(),
    provider: model.provider,
    modelId,
    inputTokens: estimateInputTokens(inputText),
    outputTokens: Math.max(0, outputTokens),
  };
  persistEvents([...loadEvents(), event]);
}

const USAGE_OUTPUT_MATCH_MS = 20 * 60_000;

/** Attach estimated assistant output tokens to the send event for this turn. */
export function recordUsageOutput(modelId: ModelId, outputText: string) {
  const out = estimateInputTokens(outputText);
  if (out <= 0) return;
  const events = loadEvents();
  const now = Date.now();
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.modelId === modelId && now - e.ts < USAGE_OUTPUT_MATCH_MS) {
      const next = [...events];
      next[i] = { ...e, outputTokens: out };
      persistEvents(next);
      return;
    }
  }
}

export type ModelUsageRow = {
  modelId: ModelId;
  label: string;
  provider: ModelSource;
  totals: UsageTotals;
  estimatedUsd: number;
};

export type DailyUsageBucket = {
  dayStart: number;
  label: string;
  totalTokens: number;
  requests: number;
};

/** Relative pricing from model points — not provider billing. */
const EST_USD_PER_M_TOKENS_AT_ONE_POINT = 0.35;

export function estimateEventCostUsd(e: UsageEvent): number {
  const points = getModel(e.modelId).points;
  const weighted =
    e.inputTokens * 0.55 + e.outputTokens;
  return (weighted / 1_000_000) * EST_USD_PER_M_TOKENS_AT_ONE_POINT * points;
}

export function estimateUsageCostUsd(events: UsageEvent[]): number {
  return events.reduce((sum, e) => sum + estimateEventCostUsd(e), 0);
}

function dayStartLocal(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function computeDailyBuckets(
  events: UsageEvent[],
  dayCount = 14,
): DailyUsageBucket[] {
  const todayStart = dayStartLocal(Date.now());
  const buckets: DailyUsageBucket[] = [];
  const fmt = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  });

  for (let i = dayCount - 1; i >= 0; i--) {
    const dayStart = todayStart - i * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    const dayEvents = events.filter((e) => e.ts >= dayStart && e.ts < dayEnd);
    const totals = reduceUsageTotals(dayEvents);
    buckets.push({
      dayStart,
      label: fmt.format(new Date(dayStart)),
      totalTokens: totals.totalTokens,
      requests: totals.requests,
    });
  }
  return buckets;
}

export function computeModelUsageRows(events: UsageEvent[]): ModelUsageRow[] {
  const byModel = new Map<ModelId, UsageEvent[]>();
  for (const e of events) {
    const list = byModel.get(e.modelId) ?? [];
    list.push(e);
    byModel.set(e.modelId, list);
  }

  const rows: ModelUsageRow[] = [];
  for (const [modelId, list] of byModel) {
    const def = getModel(modelId);
    const totals = reduceUsageTotals(list);
    rows.push({
      modelId,
      label: def.label,
      provider: def.provider,
      totals,
      estimatedUsd: list.reduce((n, ev) => n + estimateEventCostUsd(ev), 0),
    });
  }

  rows.sort((a, b) => b.totals.totalTokens - a.totals.totalTokens);
  return rows;
}

function eventTokens(e: UsageEvent): number {
  return e.inputTokens + e.outputTokens;
}

export function reduceUsageTotals(events: UsageEvent[]): UsageTotals {
  if (events.length === 0) {
    return {
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
  }
  let inputTokens = 0;
  let outputTokens = 0;
  for (const e of events) {
    inputTokens += e.inputTokens;
    outputTokens += e.outputTokens;
  }
  return {
    requests: events.length,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}

function eventsSince(events: UsageEvent[], ms: number): UsageEvent[] {
  const cutoff = Date.now() - ms;
  return events.filter((e) => e.ts >= cutoff);
}

function weekStartUtc(ts: number): number {
  const d = new Date(ts);
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  d.setUTCDate(d.getUTCDate() - diff);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

function averageWeekly(events: UsageEvent[]): {
  tokens: number;
  requests: number;
} {
  if (events.length === 0) return { tokens: 0, requests: 0 };

  const oldest = Math.min(...events.map((e) => e.ts));
  const span = Math.max(Date.now() - oldest, 60_000);
  const totalTokens = events.reduce((n, e) => n + eventTokens(e), 0);

  if (span < WEEK_MS) {
    const scale = WEEK_MS / span;
    return {
      tokens: totalTokens * scale,
      requests: events.length * scale,
    };
  }

  const byWeek = new Map<number, { tokens: number; requests: number }>();
  for (const e of events) {
    const key = weekStartUtc(e.ts);
    const row = byWeek.get(key) ?? { tokens: 0, requests: 0 };
    row.tokens += eventTokens(e);
    row.requests += 1;
    byWeek.set(key, row);
  }

  const weeks = [...byWeek.values()];
  return {
    tokens: weeks.reduce((n, w) => n + w.tokens, 0) / weeks.length,
    requests: weeks.reduce((n, w) => n + w.requests, 0) / weeks.length,
  };
}

export function computeUsageSummary(events: UsageEvent[]): UsageSummary {
  const last5h = reduceUsageTotals(eventsSince(events, FIVE_HOURS_MS));
  const totalTokens = events.reduce((n, e) => n + eventTokens(e), 0);
  const weekly = averageWeekly(events);

  return {
    last5h,
    averagePerRequest:
      events.length > 0 ? totalTokens / events.length : 0,
    averageWeeklyTokens: weekly.tokens,
    averageWeeklyRequests: weekly.requests,
    hasData: events.length > 0,
  };
}

export function computeProviderUsage(
  events: UsageEvent[],
  provider: ProviderId,
): ProviderUsageRow {
  const mine = events.filter((e) => e.provider === provider);
  return {
    provider,
    last5h: reduceUsageTotals(eventsSince(mine, FIVE_HOURS_MS)),
    last7d: reduceUsageTotals(eventsSince(mine, WEEK_MS)),
    allTime: reduceUsageTotals(mine),
  };
}

let cachedEvents: UsageEvent[] = loadEvents();
let cachedSummary = computeUsageSummary(cachedEvents);

function refreshCache() {
  cachedEvents = loadEvents();
  cachedSummary = computeUsageSummary(cachedEvents);
}

refreshCache();

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) refreshCache();
  });
}

export function subscribeUsageLedger(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getUsageEventsSnapshot(): UsageEvent[] {
  return cachedEvents;
}

export function getUsageSummarySnapshot(): UsageSummary {
  return cachedSummary;
}

export function formatTokenCount(n: number): string {
  const v = Math.max(0, n);
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 10_000) return `${Math.round(v / 1000)}k`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

export function formatRequestCount(n: number): string {
  const v = Math.max(0, n);
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`;
  if (v > 0 && v < 1) return "<1";
  return String(Math.round(v));
}
