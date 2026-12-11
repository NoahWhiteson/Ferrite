const TOKEN_KEY = "ade-jev-typesafe-token";

/** Persist locally; never surface in UI after save. */
export function saveJevTypesafeToken(token: string) {
  const trimmed = token.trim();
  if (!trimmed) return;
  localStorage.setItem(TOKEN_KEY, trimmed);
}

export function hasJevTypesafeToken(): boolean {
  const t = localStorage.getItem(TOKEN_KEY)?.trim() ?? "";
  return t.length >= 8;
}

export function clearJevTypesafeToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/** Internal — chat pipeline only. */
export function readJevTypesafeToken(): string {
  return localStorage.getItem(TOKEN_KEY)?.trim() ?? "";
}