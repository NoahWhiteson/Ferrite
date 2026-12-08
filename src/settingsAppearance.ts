const STORAGE_KEY = "ade-settings-appearance";

export type ThemeMode = "dark" | "light";
export type BackdropId = "space" | "pond" | "garden";

export type AppearanceSettings = {
  theme: ThemeMode;
  backdropEnabled: boolean;
  backdropId: BackdropId;
};

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  theme: "dark",
  backdropEnabled: true,
  backdropId: "space",
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function readFromStorage(): AppearanceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppearanceSettings>;
    const theme =
      parsed.theme === "light" || parsed.theme === "dark"
        ? parsed.theme
        : DEFAULT_APPEARANCE_SETTINGS.theme;
    const backdropId =
      parsed.backdropId === "space" ||
      parsed.backdropId === "pond" ||
      parsed.backdropId === "garden"
        ? parsed.backdropId
        : DEFAULT_APPEARANCE_SETTINGS.backdropId;
    return {
      theme,
      backdropId,
      backdropEnabled:
        typeof parsed.backdropEnabled === "boolean"
          ? parsed.backdropEnabled
          : DEFAULT_APPEARANCE_SETTINGS.backdropEnabled,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
}

let cachedSnapshot: AppearanceSettings = readFromStorage();

export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAppearanceSnapshot(): AppearanceSettings {
  return cachedSnapshot;
}

export function loadAppearanceSettings(): AppearanceSettings {
  return { ...cachedSnapshot };
}

export function saveAppearanceSettings(settings: AppearanceSettings) {
  cachedSnapshot = { ...settings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedSnapshot));
  applyAppearanceToDocument(cachedSnapshot);
  notify();
}

export function applyAppearanceToDocument(settings: AppearanceSettings) {
  document.documentElement.dataset.theme = settings.theme;
}