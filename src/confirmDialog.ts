/** Native confirm in Tauri; `window.confirm` does not block in the webview. */
export async function confirmDialog(
  message: string,
  title = "Confirm",
): Promise<boolean> {
  try {
    const { ask } = await import("@tauri-apps/plugin-dialog");
    return await ask(message, { title, kind: "warning" });
  } catch {
    return window.confirm(message);
  }
}