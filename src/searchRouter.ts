const SEARCH_GATE_SYSTEM = `You decide if the latest user message needs live web search before answering. You may see recent thread context — use it to interpret follow-ups ("what about them?", "price now?").
Search when: current events, news, weather, prices, sports scores, product releases, "today"/"latest"/"now", verifying fast-changing facts, finding official links, local hours, stock/crypto, election results, who won, release dates after 2024, comparing products/services the user is shopping for, library/framework **version** or breaking changes, API docs, error messages that look version-specific, anything likely wrong without fresh data.
Do NOT search when: pure math, creative writing, roleplay, personal advice, memory or feelings, stable history/science taught in school, rewriting text, explaining well-known concepts, casual chat, song lyrics, hypotheticals, pure UI/design feedback — unless the user clearly needs a live URL or current fact.
Reply JSON only: {"search":boolean,"query":string}
If search is true, query is a concise search-engine query (max 14 words) including disambiguation from context. If false, query must be "".`;

export type SearchGateResult = {
  search: boolean;
  query: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export async function shouldSearchWeb(
  apiKey: string,
  userMessage: string,
  threadContext?: string,
): Promise<SearchGateResult> {
  const text = userMessage.trim();
  if (!text) return { search: false, query: "" };

  const userBlock = threadContext?.trim()
    ? `Recent thread:\n${threadContext.trim().slice(0, 2400)}\n\nLatest message:\n${text.slice(0, 2000)}`
    : text.slice(0, 2000);

  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: SEARCH_GATE_SYSTEM },
        { role: "user", content: userBlock },
      ],
      stream: false,
      temperature: 0,
      max_tokens: 80,
      response_format: { type: "json_object" },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Search gate ${res.status}: ${body.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const raw = json.choices?.[0]?.message?.content ?? "{}";
  let parsed: { search?: boolean; query?: string };
  try {
    parsed = JSON.parse(raw) as { search?: boolean; query?: string };
  } catch {
    return { search: false, query: "" };
  }

  return {
    search: parsed.search === true,
    query: typeof parsed.query === "string" ? parsed.query.trim() : "",
    usage: json.usage,
  };
}