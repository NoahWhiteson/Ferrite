const STORAGE_KEY = "ade-settings-account";

export type AccountSettings = {
  displayName: string;
  username: string;
  email: string;
  avatarDataUrl: string | null;
};

export const DEFAULT_ACCOUNT_SETTINGS: AccountSettings = {
  displayName: "Noah Whiteson",
  username: "noah",
  email: "noah@example.com",
  avatarDataUrl: null,
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function readAccountFromStorage(): AccountSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ACCOUNT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AccountSettings>;
    return { ...DEFAULT_ACCOUNT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_ACCOUNT_SETTINGS };
  }
}

/** Stable reference for useSyncExternalStore until saveAccountSettings runs. */
let cachedSnapshot: AccountSettings = readAccountFromStorage();

export function subscribeAccountSettings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAccountSettingsSnapshot(): AccountSettings {
  return cachedSnapshot;
}

export function loadAccountSettings(): AccountSettings {
  return { ...cachedSnapshot };
}

export function saveAccountSettings(settings: AccountSettings) {
  cachedSnapshot = { ...settings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedSnapshot));
  notify();
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

const MAX_AVATAR_BYTES = 1_500_000;

export function readAvatarFile(file: File): Promise<string | null> {
  if (!file.type.startsWith("image/")) return Promise.resolve(null);
  if (file.size > MAX_AVATAR_BYTES) return Promise.resolve(null);

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}