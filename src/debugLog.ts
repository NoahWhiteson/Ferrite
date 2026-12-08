export type DebugLevel = "debug" | "info" | "warn" | "error";

export type DebugEntry = {
  id: number;
  ts: number;
  level: DebugLevel;
  category: string;
  message: string;
  detail?: string;
};

const MAX_ENTRIES = 800;
let nextId = 1;
let entries: DebugEntry[] = [];
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function serializeDetail(detail: unknown): string | undefined {
  if (detail === undefined) {
    return undefined;
  }
  if (typeof detail === "string") {
    return detail;
  }
  try {
    return JSON.stringify(detail, null, 2);
  } catch {
    return String(detail);
  }
}

export function debugLog(
  level: DebugLevel,
  category: string,
  message: string,
  detail?: unknown,
): void {
  const entry: DebugEntry = {
    id: nextId++,
    ts: Date.now(),
    level,
    category,
    message,
    detail: serializeDetail(detail),
  };
  entries = [...entries.slice(-(MAX_ENTRIES - 1)), entry];
  notify();
}

export function subscribeDebugLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getDebugEntries(): readonly DebugEntry[] {
  return entries;
}

export function clearDebugLog(): void {
  entries = [];
  notify();
}

export function formatDebugLogForCopy(): string {
  return entries
    .map((e) => {
      const time = new Date(e.ts).toISOString();
      const head = `[${time}] ${e.level.toUpperCase()} ${e.category}: ${e.message}`;
      return e.detail ? `${head}\n${e.detail}` : head;
    })
    .join("\n\n");
}