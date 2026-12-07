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

export function toggleFavorite(id: ModelId): boolean {
  const current = getFavoriteIds();
  const next = current.includes(id)
    ? current.filter((x) => x !== id)
    : [...current, id];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next.includes(id);
}