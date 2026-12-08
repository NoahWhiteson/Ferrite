export function hostnameFromHref(href: string): string | null {
  try {
    const u = new URL(href);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

/** Google favicon endpoint — small, cache-friendly, works for most sites. */
export function faviconUrlForHref(href: string, size = 16): string | null {
  const host = hostnameFromHref(href);
  if (!host) return null;
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=${size}`;
}