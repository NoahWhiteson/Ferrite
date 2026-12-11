import { getAvailableModels, type ModelId } from "./models";

const STORAGE_KEY = "ade-model-usage";

export const DEFAULT_TOP_MODEL_IDS: ModelId[] = [
  "claude-opus-5-5",
  "gpt-6.2-sol",
  "gemini-2.5-pro",
];

type UsageMap = Partial<Record<ModelId, number>>;

function loadUsage(): UsageMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as UsageMap;
  } catch {
    return {};
  }
}

function saveUsage(map: UsageMap) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

export function recordModelUse(id: ModelId) {
  const map = loadUsage();
  map[id] = (map[id] ?? 0) + 1;
  saveUsage(map);
}

export function getTopUsedModelIds(limit = 3): ModelId[] {
  const usage = loadUsage();
  const hasData = Object.values(usage).some((n) => (n ?? 0) > 0);

  if (!hasData) {
    return DEFAULT_TOP_MODEL_IDS.slice(0, limit);
  }

  const ranked = getAvailableModels()
    .map((m) => ({ id: m.id, count: usage[m.id] ?? 0 }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);

  const out: ModelId[] = [];
  for (const row of ranked) {
    if (out.length >= limit) break;
    if (!out.includes(row.id)) out.push(row.id);
  }

  for (const id of DEFAULT_TOP_MODEL_IDS) {
    if (out.length >= limit) break;
    if (!out.includes(id)) out.push(id);
  }

  return out.slice(0, limit);
}
