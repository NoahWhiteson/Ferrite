import { hasJevTypesafeToken } from "./jevTokenStore";

const STORAGE_KEY = "ade-settings-experimental";

export type ExperimentalSettings = {
  jevEnabled: boolean;
};

export const DEFAULT_EXPERIMENTAL_SETTINGS: ExperimentalSettings = {
  jevEnabled: false,
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

let snapshot: ExperimentalSettings = loadExperimentalSettingsFromStorage();

function loadExperimentalSettingsFromStorage(): ExperimentalSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EXPERIMENTAL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ExperimentalSettings>;
    return {
      jevEnabled: parsed.jevEnabled === true,
    };
  } catch {
    return { ...DEFAULT_EXPERIMENTAL_SETTINGS };
  }
}

export function subscribeExperimentalSettings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getExperimentalSettingsSnapshot(): ExperimentalSettings {
  return { ...snapshot };
}

export function saveExperimentalSettings(settings: ExperimentalSettings) {
  snapshot = { jevEnabled: settings.jevEnabled };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  notify();
}

export function isJevActive(): boolean {
  return snapshot.jevEnabled && hasJevTypesafeToken();
}