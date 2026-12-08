export type ParsedOfferPlan = {
  topic: string;
  reason: string;
};

export type ParsedWritePlan = {
  title: string;
  emoji: string;
  markdown: string;
  complete: boolean;
};

export function parseOfferPlanTool(argsJson: string): ParsedOfferPlan | null {
  let args: { topic?: unknown; reason?: unknown } = {};
  try {
    args = JSON.parse(argsJson) as typeof args;
  } catch {
    return null;
  }
  const topic = typeof args.topic === "string" ? args.topic.trim() : "";
  if (!topic) return null;
  const reason =
    typeof args.reason === "string" ? args.reason.trim() : "";
  return { topic, reason };
}

function extractPartialJsonStringField(
  raw: string,
  field: string,
): string | null {
  const key = `"${field}"`;
  const keyIdx = raw.indexOf(key);
  if (keyIdx < 0) return null;
  const colon = raw.indexOf(":", keyIdx + key.length);
  if (colon < 0) return null;
  let i = colon + 1;
  while (i < raw.length && /\s/.test(raw[i] ?? "")) i += 1;
  if (raw[i] !== '"') return null;
  i += 1;
  let out = "";
  while (i < raw.length) {
    const ch = raw[i]!;
    if (ch === "\\" && i + 1 < raw.length) {
      const next = raw[i + 1]!;
      if (next === "n") out += "\n";
      else if (next === "r") out += "\r";
      else if (next === "t") out += "\t";
      else if (next === '"') out += '"';
      else if (next === "\\") out += "\\";
      else out += next;
      i += 2;
      continue;
    }
    if (ch === '"') break;
    out += ch;
    i += 1;
  }
  return out;
}

/** Parse full or in-progress streamed tool JSON for write_plan. */
export function parsePartialWritePlanTool(
  argsJson: string,
  fallbackTitle = "",
): ParsedWritePlan | null {
  const trimmed = argsJson.trim();
  if (!trimmed) return null;
  const full = parseWritePlanTool(trimmed);
  if (full) return full;
  let title = extractPartialJsonStringField(trimmed, "title")?.trim() ?? "";
  const markdown = extractPartialJsonStringField(trimmed, "markdown");
  if (!title) title = fallbackTitle.trim();
  if (!title && markdown == null) return null;
  if (!title) title = fallbackTitle.trim() || "Project plan";
  const emoji =
    extractPartialJsonStringField(trimmed, "emoji")?.trim() || "📋";
  const complete = /"complete"\s*:\s*true\b/.test(trimmed);
  return {
    title,
    emoji,
    markdown: markdown ?? "",
    complete,
  };
}

export function parseWritePlanTool(argsJson: string): ParsedWritePlan | null {
  let args: {
    title?: unknown;
    emoji?: unknown;
    markdown?: unknown;
    complete?: unknown;
  } = {};
  try {
    args = JSON.parse(argsJson) as typeof args;
  } catch {
    return null;
  }
  const title = typeof args.title === "string" ? args.title.trim() : "";
  const emoji = typeof args.emoji === "string" ? args.emoji.trim() : "📋";
  const markdown = typeof args.markdown === "string" ? args.markdown : "";
  if (!title) return null;
  const complete = args.complete === true;
  return { title, emoji: emoji || "📋", markdown, complete };
}