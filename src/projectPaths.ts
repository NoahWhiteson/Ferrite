export function slugifyProjectName(name: string): string {
  let out = "";
  let prevHyphen = false;
  for (const ch of name.trim().toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) {
      out += ch;
      prevHyphen = false;
    } else if (!prevHyphen && out.length > 0) {
      out += "-";
      prevHyphen = true;
    }
  }
  out = out.replace(/-+$/, "");
  return out || "project";
}

export const DEFAULT_WORKSPACE_PATH = "~/Documents/Ferrite/Workspace";

export function defaultProjectPathFallback(title: string): string {
  return `~/Documents/Ferrite/${slugifyProjectName(title)}`;
}

export function expandHomePath(path: string): string {
  const trimmed = path.trim();
  if (trimmed.startsWith("~/")) {
    return trimmed;
  }
  return trimmed;
}

export function isTauriApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function formatPathForDisplay(path: string, max = 52): string {
  const trimmed = path.trim();
  if (trimmed.length <= max) return trimmed;
  const head = Math.max(14, Math.floor(max * 0.35));
  const tail = max - head - 1;
  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`;
}