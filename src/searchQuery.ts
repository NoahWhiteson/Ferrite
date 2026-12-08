const QUESTION_PREFIX =
  /^(who|what|when|where|why|how)\s*(?:'s|s| is| are| was| were)\s+/i;

const LEADING_BOILERPLATE =
  /^(?:please\s+)?(?:tell me about|look up|search for|find out about|info on|information on)\s+/i;

const TRAILING_QUESTION =
  /\s+(?:(?:who|what|when|where|why|how)\s*(?:'s|s| is| are| was| were))\s*$/i;

/** Turn natural-language questions into a search-engine query. */
export function normalizeSearchQuery(text: string): string {
  let q = text.trim().replace(/\s+/g, " ");
  q = q.replace(QUESTION_PREFIX, "");
  q = q.replace(LEADING_BOILERPLATE, "");
  q = q.replace(TRAILING_QUESTION, "");
  q = q.replace(/[?.!]+$/g, "").trim();
  return q.slice(0, 400) || text.trim().slice(0, 400);
}

export function gateQueryLooksBroken(gateQuery: string): boolean {
  const g = gateQuery.trim();
  if (!g) return true;
  if (QUESTION_PREFIX.test(g)) return true;
  if (TRAILING_QUESTION.test(g)) return true;
  // "David Whiteson who is" — function words after a proper-looking tail
  if (/\b(who|what)\s+is\b/i.test(g) && g.split(/\s+/).length <= 6) return true;
  return false;
}

export function pickSearchQuery(opts: {
  forceWeb: boolean;
  userText: string;
  gateQuery: string;
  gateSearch: boolean;
}): string {
  const fromUser = normalizeSearchQuery(opts.userText);
  if (opts.forceWeb) {
    const g = normalizeSearchQuery(opts.gateQuery);
    if (opts.gateSearch && g && !gateQueryLooksBroken(opts.gateQuery)) {
      return g;
    }
    return fromUser;
  }
  if (opts.gateSearch && opts.gateQuery.trim()) {
    const g = normalizeSearchQuery(opts.gateQuery);
    return gateQueryLooksBroken(opts.gateQuery) ? fromUser : g;
  }
  return fromUser;
}