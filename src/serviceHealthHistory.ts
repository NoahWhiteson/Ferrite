import type { HealthStatus, ServiceHealthId } from "./serviceHealth";

const STORAGE_KEY = "ade-service-health-history";
const HISTORY_VERSION = 1;
const HISTORY_DAYS = 90;

export type DayOutcome = "unknown" | "up" | "down";

type Stored = {
  version: number;
  /** serviceId → YYYY-MM-DD → outcome */
  days: Partial<Record<ServiceHealthId, Record<string, DayOutcome>>>;
};

function todayKey(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function readStored(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: HISTORY_VERSION, days: {} };
    const parsed = JSON.parse(raw) as Stored;
    if (parsed.version !== HISTORY_VERSION || !parsed.days) {
      return { version: HISTORY_VERSION, days: {} };
    }
    return parsed;
  } catch {
    return { version: HISTORY_VERSION, days: {} };
  }
}

function writeStored(data: Stored) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* quota */
  }
}

function pruneOld(days: Record<string, DayOutcome>): Record<string, DayOutcome> {
  const cutoff = Date.now() - HISTORY_DAYS * 86_400_000;
  const minKey = todayKey(cutoff);
  const next: Record<string, DayOutcome> = {};
  for (const [key, value] of Object.entries(days)) {
    if (key >= minKey) next[key] = value;
  }
  return next;
}

export function recordServiceHealthResult(
  id: ServiceHealthId,
  status: HealthStatus,
): void {
  if (status === "skipped" || status === "idle" || status === "running") return;
  const stored = readStored();
  const bucket = { ...(stored.days[id] ?? {}) };
  bucket[todayKey()] = status === "ok" ? "up" : "down";
  stored.days[id] = pruneOld(bucket);
  writeStored(stored);
}

export function getDayOutcomes(
  id: ServiceHealthId,
  dayCount = HISTORY_DAYS,
): DayOutcome[] {
  const stored = readStored();
  const bucket = stored.days[id] ?? {};
  const out: DayOutcome[] = [];
  const now = Date.now();
  for (let i = dayCount - 1; i >= 0; i -= 1) {
    const key = todayKey(now - i * 86_400_000);
    out.push(bucket[key] ?? "unknown");
  }
  return out;
}

export function uptimePercent(id: ServiceHealthId, dayCount = HISTORY_DAYS): number | null {
  const outcomes = getDayOutcomes(id, dayCount);
  let up = 0;
  let down = 0;
  for (const o of outcomes) {
    if (o === "up") up += 1;
    if (o === "down") down += 1;
  }
  const total = up + down;
  if (total === 0) return null;
  return (up / total) * 100;
}

export function formatUptime(pct: number | null): string {
  if (pct === null) return "—";
  if (pct >= 99.995) return "100%";
  return `${pct.toFixed(pct >= 99 ? 3 : 1)}%`;
}