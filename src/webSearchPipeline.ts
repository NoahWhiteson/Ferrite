import { debugLog } from "./debugLog";

export type WebSearchHit = {
  title: string;
  url: string;
  snippet: string;
};

export const WEB_SEARCH_INSTRUCTIONS = `## Web search (active)
Fresh web results are appended below this prompt. Use them for current events, facts, and anything that needs up-to-date or external verification.
- Cite with markdown links: [short label](full URL). Prefer site name or article title as the label.
- Only claim what the snippets support; if results are thin or conflicting, say that plainly and note disagreement.
- Synthesize across snippets — don't copy one snippet verbatim as the whole answer.
- Prefer primary sources (docs, official sites, papers) over SEO fluff when snippets disagree.
- Do not dump a raw source list at the end — the UI already shows sources from your links.
- For people, companies, or world facts: answer from these snippets first. Do **not** grep or list_directory the workspace unless the user asked about project files or the name appears in the thread as a codebase topic.`;

export function formatSearchContext(hits: WebSearchHit[]): string {
  if (!hits.length) {
    return "## Web search results\nNo results returned for this query. Answer from general knowledge and note that live search found nothing.";
  }
  const body = hits
    .map(
      (h, i) =>
        `[${i + 1}] **${h.title}**\nURL: ${h.url}\n${h.snippet.trim() || "(no snippet)"}`,
    )
    .join("\n\n");
  return `## Web search results\n${body}`;
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function runWebSearch(query: string): Promise<WebSearchHit[]> {
  const q = query.trim().slice(0, 400);
  if (!q) return [];

  if (!isTauri()) {
    throw new Error("Web search runs in the Ferrite desktop app.");
  }

  const t0 = performance.now();
  debugLog("info", "web-pipeline", "invoke web_search_hits", { query: q });
  const { invoke } = await import("@tauri-apps/api/core");
  const hits = await invoke<WebSearchHit[]>("web_search_hits", {
    query: q,
    max_results: 10,
  });
  debugLog("info", "web-pipeline", `web_search_hits ok (${Math.round(performance.now() - t0)}ms)`, {
    count: hits.length,
  });

  if (!hits.length) {
    throw new Error("Search returned no parseable results");
  }
  return hits;
}

export function buildThreadContext(
  messages: Array<{ role: string; content?: string; parts?: Array<{ type: string; content?: string }> }>,
): string {
  const lines: string[] = [];
  for (const msg of messages.slice(-10)) {
    if (msg.role === "user" && msg.content) {
      lines.push(`User: ${msg.content.trim()}`);
    } else if (msg.role === "assistant" && msg.parts) {
      const text = msg.parts
        .filter((p) => p.type === "text")
        .map((p) => p.content ?? "")
        .join("\n")
        .trim();
      if (text) lines.push(`Assistant: ${text.slice(0, 800)}`);
    }
  }
  return lines.join("\n");
}