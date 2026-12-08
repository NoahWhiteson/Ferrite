import { BASIC_AGENT_TOOLS, type ToolActionKind } from "./agentToolActions";

export type ToolRunRequest = {
  kind: ToolActionKind;
  path: string;
  content?: string;
  query?: string;
};

export type ToolRunResult =
  | { ok: true; summary: string }
  | { ok: false; error: string };

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(cmd, args);
}

export function toolKindFromName(name: string): ToolActionKind | null {
  const def = BASIC_AGENT_TOOLS.find((t) => t.name === name);
  return def?.kind ?? null;
}

type TerminalInfo = { id: string; title: string; running: boolean };

export async function runAgentToolByName(
  name: string,
  argsJson: string,
): Promise<{ kind: ToolActionKind; path: string; result: ToolRunResult }> {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(argsJson) as Record<string, unknown>;
  } catch {
    return {
      kind: "read",
      path: "?",
      result: { ok: false, error: "Invalid tool arguments JSON" },
    };
  }

  const kind = toolKindFromName(name);
  if (!kind) {
    return {
      kind: "read",
      path: "?",
      result: { ok: false, error: `Unknown tool: ${name}` },
    };
  }

  if (
    kind === "terminal_create" ||
    kind === "terminal_exec" ||
    kind === "terminal_close"
  ) {
    const result = await runTerminalTool(kind, args);
    let path = "terminal";
    if (kind === "terminal_exec") {
      path =
        typeof args.command === "string" ? args.command : "command";
    } else if (kind === "terminal_create") {
      path =
        typeof args.title === "string" && args.title.trim()
          ? args.title.trim()
          : "New shell";
    } else if (args.close_all === true) {
      path = "all";
    } else if (typeof args.terminal_id === "string" && args.terminal_id.trim()) {
      path = args.terminal_id.trim();
    }
    return { kind, path, result };
  }

  const path = typeof args.path === "string" ? args.path : ".";
  const result = await runAgentTool({
    kind,
    path,
    content: typeof args.content === "string" ? args.content : undefined,
    query: typeof args.query === "string" ? args.query : undefined,
  });

  return { kind, path, result };
}

async function runTerminalTool(
  kind: ToolActionKind,
  args: Record<string, unknown>,
): Promise<ToolRunResult> {
  if (!isTauri()) {
    return {
      ok: false,
      error:
        "Terminal tools run in the Ferrite desktop app (Tauri), not in browser-only preview.",
    };
  }

  try {
    if (kind === "terminal_create") {
      const title =
        typeof args.title === "string" ? args.title : undefined;
      const cwd = typeof args.cwd === "string" ? args.cwd : undefined;
      const info = await invoke<TerminalInfo>("terminal_spawn", { title, cwd });
      return {
        ok: true,
        summary: `Created terminal "${info.title}" (id: ${info.id}). The user can see it in the terminal panel.`,
      };
    }

    if (kind === "terminal_close") {
      const list = await invoke<TerminalInfo[]>("terminal_list", {});
      if (list.length === 0) {
        return { ok: true, summary: "No open terminals." };
      }

      if (args.close_all === true) {
        for (const t of list) {
          await invoke("terminal_kill", { id: t.id });
        }
        return {
          ok: true,
          summary: `Closed ${list.length} terminal${list.length === 1 ? "" : "s"}.`,
        };
      }

      let terminalId =
        typeof args.terminal_id === "string" ? args.terminal_id.trim() : "";
      if (!terminalId) {
        terminalId = list[list.length - 1]?.id ?? "";
      }
      if (!terminalId) {
        return { ok: false, error: "No terminal to close" };
      }

      const target = list.find((t) => t.id === terminalId);
      await invoke("terminal_kill", { id: terminalId });
      return {
        ok: true,
        summary: target
          ? `Closed terminal "${target.title}" (${terminalId}).`
          : `Closed terminal ${terminalId}.`,
      };
    }

    if (kind === "terminal_exec") {
      const command = typeof args.command === "string" ? args.command.trim() : "";
      if (!command) return { ok: false, error: "command is required" };

      const waitMs =
        typeof args.wait_ms === "number" && Number.isFinite(args.wait_ms)
          ? args.wait_ms
          : undefined;

      const interactiveId =
        typeof args.terminal_id === "string" ? args.terminal_id.trim() : "";

      if (interactiveId) {
        const output = await invoke<string>("terminal_exec", {
          id: interactiveId,
          command,
          waitMs,
        });
        const clipped =
          output.length > 20_000
            ? `…${output.slice(-20_000)}`
            : output || "(no output yet)";
        return {
          ok: true,
          summary: `terminal_id: ${interactiveId}\n\n${clipped}`,
        };
      }

      const output = await invoke<string>("workspace_run_command", {
        command,
        waitMs,
      });

      const clipped =
        output.length > 20_000
          ? `…${output.slice(-20_000)}`
          : output || "(no output)";

      return {
        ok: true,
        summary: clipped,
      };
    }

    return { ok: false, error: "Unsupported terminal tool" };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runAgentTool(
  request: ToolRunRequest,
): Promise<ToolRunResult> {
  if (!isTauri()) {
    return {
      ok: false,
      error: "Workspace tools run in the Ferrite desktop app (Tauri), not in browser-only preview.",
    };
  }

  try {
    switch (request.kind) {
      case "read": {
        const text = await invoke<string>("workspace_read_file", {
          path: request.path,
        });
        const clipped =
          text.length > 24_000
            ? `${text.slice(0, 24_000)}\n… [truncated]`
            : text;
        return { ok: true, summary: clipped };
      }
      case "edit":
      case "create": {
        if (request.content == null) {
          return { ok: false, error: "content is required" };
        }
        await invoke("workspace_write_file", {
          path: request.path,
          content: request.content,
        });
        return { ok: true, summary: `Wrote ${request.path}` };
      }
      case "delete": {
        await invoke("workspace_delete_file", { path: request.path });
        return { ok: true, summary: `Deleted ${request.path}` };
      }
      case "list": {
        const listing = await invoke<string>("workspace_list_directory", {
          path: request.path || ".",
        });
        return { ok: true, summary: listing || "(empty)" };
      }
      case "search": {
        const q = request.query?.trim();
        if (!q) return { ok: false, error: "query is required" };
        const hits = await invoke<string>("workspace_search_files", {
          query: q,
          path: request.path && request.path !== "." ? request.path : null,
        });
        return { ok: true, summary: hits || "No matches" };
      }
      default:
        return { ok: false, error: "Unsupported tool" };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}