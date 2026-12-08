const STORAGE_KEY = "ade-settings-general";

export type ToolRoundLimit = "6" | "32" | "64" | "128" | "unlimited";

export type GeneralSettings = {
  language: string;
  region: string;
  enterToSend: boolean;
  spellcheck: boolean;
  launchAtLogin: boolean;
  checkUpdates: boolean;
  maxToolRounds: ToolRoundLimit;
};

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  language: "en-US",
  region: "america_new_york",
  enterToSend: true,
  spellcheck: true,
  launchAtLogin: false,
  checkUpdates: true,
  maxToolRounds: "128",
};

export const TOOL_ROUND_LIMIT_OPTIONS = [
  { value: "6", label: "6" },
  { value: "32", label: "32" },
  { value: "64", label: "64" },
  { value: "128", label: "128" },
  { value: "unlimited", label: "Unlimited" },
] as const satisfies readonly { value: ToolRoundLimit; label: string }[];

export function loadGeneralSettings(): GeneralSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GENERAL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GeneralSettings>;
    return {
      ...DEFAULT_GENERAL_SETTINGS,
      ...parsed,
      maxToolRounds: normalizeToolRoundLimit(parsed.maxToolRounds),
    };
  } catch {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
}

export function saveGeneralSettings(settings: GeneralSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

const TOOL_ROUND_VALUES = new Set<string>(TOOL_ROUND_LIMIT_OPTIONS.map((o) => o.value));

function normalizeToolRoundLimit(raw: unknown): ToolRoundLimit {
  if (typeof raw === "string" && TOOL_ROUND_VALUES.has(raw)) {
    return raw as ToolRoundLimit;
  }
  return DEFAULT_GENERAL_SETTINGS.maxToolRounds;
}

export function getMaxToolRoundsCap(): number | null {
  const limit = normalizeToolRoundLimit(loadGeneralSettings().maxToolRounds);
  if (limit === "unlimited") return null;
  return Number(limit);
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