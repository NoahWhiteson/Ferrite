import type { ModelId } from "./models";

const STORAGE_KEY = "ade-model-favorites";

export function getFavoriteIds(): ModelId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is ModelId => typeof id === "string");
  } catch {
    return [];
  }
}

export function isFavorite(id: ModelId): boolean {
  return getFavoriteIds().includes(id);
}

export function toggleModelFavorite(ids: readonly ModelId[]): ModelId[] {
  const current = getFavoriteIds();
  if (!ids.length) return current;
  const matches = new Set(ids);
  const next = current.some((id) => matches.has(id))
    ? current.filter((id) => !matches.has(id))
    : [...current, ids[0]];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
