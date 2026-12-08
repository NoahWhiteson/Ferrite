/** Block agent from using shell HTTP clients as a web_search workaround. */
export function isDisallowedSearchShell(command: string): boolean {
  const c = command.trim().toLowerCase();
  if (!/\b(curl|wget|fetch)\b/.test(c)) {
    return false;
  }
  return (
    c.includes("duckduckgo") ||
    c.includes("api.duckduckgo") ||
    c.includes("bing.com/search") ||
    c.includes("google.com/search") ||
    (c.includes("format=json") && c.includes("no_html")) ||
    (c.includes("wikipedia.org") &&
      (c.includes("api.php") || c.includes("opensearch")))
  );
}

export const DISALLOWED_SEARCH_SHELL_MESSAGE =
  "Shell web search is disabled (curl/wget to search engines or Wikipedia API). Web search runs automatically before the turn (or use @web). Use web_fetch on a normal site URL — do not retry search via terminal_exec.";