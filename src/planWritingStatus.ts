/** User-facing label for the plan tool row while markdown streams in. */
export function planToolStatusFromMarkdown(markdown: string): string {
  if (!markdown.trim()) return "Writing plan";

  const headings = [...markdown.matchAll(/^#{1,3}\s+(.+?)\s*$/gm)];
  const last = headings[headings.length - 1]?.[1]?.trim();
  if (!last) return "Writing plan";

  const normalized = last.replace(/\s+/g, " ");
  return `Writing ${normalized}`;
}

export function planToolDoneLabel(markdown: string): string {
  if (!markdown.trim()) return "Plan draft saved";
  return "Plan ready";
}