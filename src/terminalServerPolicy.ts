const INTERACTIVE_SERVER_PATTERNS: RegExp[] = [
  /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|preview|serve)\b/i,
  /\b(npm|pnpm|yarn|bun)\s+run\b[^\n;&|]*\b(dev|watch|preview)\b/i,
  /\b(npx|pnpm\s+(dlx|exec)|yarn\s+dlx|bunx)\s+[^\n;&|]*(vite|next|astro|remix|nuxt|webpack|parcel|sirv)\b/i,
  /\b(next|vite|astro|remix|nuxt|webpack-dev-server)\s+(dev|serve)\b/i,
  /\buvicorn\b/i,
  /\bgunicorn\b/i,
  /\bflask\s+run\b/i,
  /\brails\s+s(erver)?\b/i,
  /\bpython\s+-m\s+http\.server\b/i,
  /\bng\s+serve\b/i,
  /\bexpo\s+start\b/i,
  /\bturbo\s+run\s+dev\b/i,
  /\bdocker\s+compose\s+up\b(?![^\n;&|]*\s-d\b)/i,
  /\bdeno\s+run\b[^\n;&|]*--watch/i,
  /\bcargo\s+(run|watch)\b/i,
  /\bgo\s+run\b/i,
];

/** Dev servers and other long-lived processes — must use a visible PTY, not workspace_run_command. */
export function isInteractiveServerCommand(command: string): boolean {
  const trimmed = command.trim();
  if (!trimmed) return false;
  const head = trimmed.split(/[;&|]/)[0]?.trim() ?? trimmed;
  return INTERACTIVE_SERVER_PATTERNS.some((re) => re.test(head));
}

export function terminalTitleForCommand(command: string): string {
  const head = command.trim().split(/[;&|]/)[0]?.trim() ?? command.trim();
  const runScript =
    head.match(/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?([^\s]+)/i) ??
    head.match(/\b(?:next|vite|astro|remix|nuxt)\s+(\S+)/i);
  if (runScript?.[1]) {
    const name = runScript[1].replace(/^run\s+/, "");
    return name.length > 28 ? `${name.slice(0, 26)}…` : name;
  }
  if (head.length <= 32) return head;
  return `${head.slice(0, 30)}…`;
}