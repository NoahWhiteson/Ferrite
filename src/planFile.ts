import { isTauriApp } from "./projectPaths";

/** Plan markdown saved in the active chat workspace. */
export const PLAN_FILE_RELATIVE = ".ade/plan.md";

export async function persistPlanMarkdown(
  markdown: string,
  title: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!markdown.trim()) return { ok: true };
  if (!isTauriApp()) {
    return { ok: false, error: "Saving plans requires the Ferrite desktop app." };
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const header = [
      "---",
      `title: ${JSON.stringify(title)}`,
      `updated: ${new Date().toISOString()}`,
      "---",
      "",
    ].join("\n");
    await invoke("workspace_write_file", {
      path: PLAN_FILE_RELATIVE,
      content: `${header}${markdown}`,
    });
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, error };
  }
}