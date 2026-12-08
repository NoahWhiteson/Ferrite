const STORAGE_KEY = "ade-settings-models";

export type ModelsSettings = {
  customRules: string;
  memoryEnabled: boolean;
};

export const DEFAULT_MODELS_SETTINGS: ModelsSettings = {
  customRules: "",
  memoryEnabled: true,
};

export function loadModelsSettings(): ModelsSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MODELS_SETTINGS };
    return { ...DEFAULT_MODELS_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_MODELS_SETTINGS };
  }
}

export function saveModelsSettings(settings: ModelsSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}