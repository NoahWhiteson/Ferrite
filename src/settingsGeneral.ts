const STORAGE_KEY = "ade-settings-general";

export type GeneralSettings = {
  language: string;
  region: string;
  enterToSend: boolean;
  spellcheck: boolean;
  launchAtLogin: boolean;
  checkUpdates: boolean;
};

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  language: "en-US",
  region: "america_new_york",
  enterToSend: true,
  spellcheck: true,
  launchAtLogin: false,
  checkUpdates: true,
};

export function loadGeneralSettings(): GeneralSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GENERAL_SETTINGS };
    return { ...DEFAULT_GENERAL_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
}

export function saveGeneralSettings(settings: GeneralSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export const LANGUAGE_OPTIONS = [
  { value: "en-US", label: "English (US)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "es", label: "Spanish" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "ja", label: "Japanese" },
] as const;

export const REGION_OPTIONS = [
  { value: "america_new_york", label: "Eastern Time (US)", emoji: "🗽" },
  { value: "america_los_angeles", label: "Pacific Time (US)", emoji: "🌴" },
  { value: "europe_london", label: "London", emoji: "🇬🇧" },
  { value: "europe_paris", label: "Paris", emoji: "🇫🇷" },
  { value: "asia_tokyo", label: "Tokyo", emoji: "🇯🇵" },
] as const;