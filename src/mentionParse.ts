const MENTION_RE = /@([a-zA-Z][\w-]*)/g;

export type MentionParseResult = {
  tags: string[];
  forceWeb: boolean;
  cleanText: string;
};

export function parseMentionTags(text: string): MentionParseResult {
  const tags: string[] = [];
  let forceWeb = false;

  for (const m of text.matchAll(MENTION_RE)) {
    const label = (m[1] ?? "").toLowerCase();
    tags.push(label);
    if (label === "web") forceWeb = true;
  }

  const cleanText = text
    .replace(MENTION_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return {
    tags,
    forceWeb,
    cleanText: cleanText || text.trim(),
  };
}