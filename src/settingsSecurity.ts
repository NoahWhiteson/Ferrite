import {
  snapApprovalStrictness,
  type ApprovalStrictnessLevel,
} from "./approvalStrictnessLevels";

const STORAGE_KEY = "ade-settings-security";

export type SecuritySettings = {
  approvalStrictness: ApprovalStrictnessLevel;
};

const DEFAULTS: SecuritySettings = {
  approvalStrictness: 50,
};

let cached: SecuritySettings | null = null;

function clampStrictness(n: number): ApprovalStrictnessLevel {
  if (!Number.isFinite(n)) return DEFAULTS.approvalStrictness;
  return snapApprovalStrictness(n);
}

export function loadSecuritySettings(): SecuritySettings {
  if (cached) return cached;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cached = { ...DEFAULTS };
      return cached;
    }
    const parsed = JSON.parse(raw) as Partial<SecuritySettings>;
    cached = {
      approvalStrictness: clampStrictness(
        parsed.approvalStrictness ?? DEFAULTS.approvalStrictness,
      ),
    };
    return cached;
  } catch {
    cached = { ...DEFAULTS };
    return cached;
  }
}

export function saveSecuritySettings(settings: SecuritySettings): void {
  const next: SecuritySettings = {
    approvalStrictness: clampStrictness(settings.approvalStrictness),
  };
  cached = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function getApprovalStrictness(): number {
  return loadSecuritySettings().approvalStrictness;
}