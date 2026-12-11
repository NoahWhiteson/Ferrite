import { debugLog } from "./debugLog";
import { isJevActive } from "./settingsExperimental";
import { jevSelectFilePaths, rankPathsForQuery } from "./jevSystemOne";
import { readJevTypesafeToken } from "./jevTokenStore";
import { usdFromTokens } from "./jevSavings";
import { isTauriApp } from "./projectPaths";

const MAX_FILES = 14;
const MAX_FILE_CHARS = 10_000;
const BASELINE_FILE_CAP = 120;

export type JevInjection = {
  suffix: string;
  tokensSaved: number;
  usdSaved: number;
  selectedPaths: string[];
};

export type JevContextBundle = {
  markdown: string;
  tokensSaved: number;
  usdSaved: number;
  selectedPaths: string[];
};

/** Appended to the system prompt only when Jev is enabled in Settings. */
export const JEV_AGENT_HINT = `

## Jev (Token Optimization Via Jev)
ADE automatically injects TypeSafe-selected file snippets into the system context at the start of each turn (for the user's message).
- Prefer that injected context before bulk read_file/grep.
- Call **jev_context** when you need **extra** snippets for a **different focus** mid-turn (new feature area, symbols, or paths) — not every round.
- Parameters: \`jev_context\` → \`{ "query": string }\` (short focus phrase: feature name, paths, or symbols).
- If Jev is off, **jev_context** is not available — use read_file, grep, and list_directory.`;

function tokenEstimate(chars: number): number {
  return Math.ceil(chars / 4);
}

async function listWorkspaceTextFiles(): Promise<string[]> {
  if (!isTauriApp()) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const raw = await invoke<string>("workspace_glob_files", {
      pattern: "**/*.{ts,tsx,js,jsx,rs,css,md,json}",
      path: null,
    });
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\.\//, ""))
      .filter(Boolean)
      .slice(0, 2_000);
  } catch (err) {
    debugLog("warn", "jev", "glob failed", err);
    return [];
  }
}

async function readWorkspaceSnippet(relativePath: string): Promise<string> {
  if (!isTauriApp()) return "";
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const text = await invoke<string>("workspace_read_file", { path: relativePath });
    return text.length > MAX_FILE_CHARS
      ? `${text.slice(0, MAX_FILE_CHARS)}\n…[truncated by Jev]`
      : text;
  } catch {
    return "";
  }
}

async function buildJevContextBundle(userQuery: string): Promise<JevContextBundle | null> {
  const query = userQuery.trim();
  if (!query) return null;

  const apiKey = readJevTypesafeToken();
  if (!apiKey) return null;

  const allFiles = await listWorkspaceTextFiles();
  if (!allFiles.length) return null;

  let selected: string[] = [];
  try {
    selected = await jevSelectFilePaths(apiKey, query, allFiles);
  } catch (err) {
    debugLog("warn", "jev", "systemone select failed", err);
  }
  if (!selected.length) {
    selected = rankPathsForQuery(allFiles, query).slice(0, MAX_FILES);
  }

  const snippets: { path: string; body: string }[] = [];
  for (const path of selected.slice(0, MAX_FILES)) {
    const body = await readWorkspaceSnippet(path);
    if (body.trim()) snippets.push({ path, body });
  }
  if (!snippets.length) return null;

  const selectedChars = snippets.reduce((n, s) => n + s.body.length, 0);
  const baselinePool = allFiles.slice(0, BASELINE_FILE_CAP);
  const avgSnippet =
    snippets.length > 0 ? selectedChars / snippets.length : 6_000;
  const baselineChars = baselinePool.length * Math.max(avgSnippet, 5_000);
  const tokensSaved = Math.max(0, tokenEstimate(baselineChars - selectedChars));
  const usdSaved = usdFromTokens(tokensSaved);

  const lines: string[] = [
    "",
    "## Jev — token-optimized workspace context",
    `Focus: ${query}`,
    "Files below were chosen for this focus. Prefer these paths; use read_file for anything else.",
    "",
  ];

  for (const { path, body } of snippets) {
    lines.push(`### \`${path}\``);
    lines.push("```");
    lines.push(body);
    lines.push("```");
    lines.push("");
  }

  return {
    markdown: lines.join("\n"),
    tokensSaved,
    usdSaved,
    selectedPaths: snippets.map((s) => s.path),
  };
}

export async function buildJevInjection(userQuery: string): Promise<JevInjection | null> {
  if (!isJevActive()) return null;
  const bundle = await buildJevContextBundle(userQuery);
  if (!bundle) return null;
  return {
    suffix: bundle.markdown,
    tokensSaved: bundle.tokensSaved,
    usdSaved: bundle.usdSaved,
    selectedPaths: bundle.selectedPaths,
  };
}

export async function runJevContextTool(query: string): Promise<
  | { ok: true; content: string; paths: string[]; tokensSaved: number; usdSaved: number }
  | { ok: false; error: string }
> {
  if (!isJevActive()) {
    return {
      ok: false,
      error:
        "Token Optimization Via Jev is disabled. Use read_file, grep, or list_directory.",
    };
  }
  const focus = query.trim();
  if (!focus) {
    return { ok: false, error: "jev_context requires a non-empty query string." };
  }
  try {
    const bundle = await buildJevContextBundle(focus);
    if (!bundle) {
      return {
        ok: false,
        error: "No readable workspace snippets matched that focus.",
      };
    }
    return {
      ok: true,
      content: bundle.markdown,
      paths: bundle.selectedPaths,
      tokensSaved: bundle.tokensSaved,
      usdSaved: bundle.usdSaved,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}