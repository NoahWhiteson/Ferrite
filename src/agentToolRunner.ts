import { searchAssetLibrary } from "./assetLibrary";
import { BASIC_AGENT_TOOLS, type ToolActionKind } from "./agentToolActions";
import {
  DISALLOWED_SEARCH_SHELL_MESSAGE,
  isDisallowedSearchShell,
} from "./searchShellPolicy";
import {
  isInteractiveServerCommand,
  terminalTitleForCommand,
} from "./terminalServerPolicy";
import { focusTerminalPanel } from "./terminalUiBridge";
import {
  cleanupChatsByAgent,
  deleteChatByAgent,
  formatWorkspaceInfoForAgent,
  getWorkspaceInfoForAgent,
  listChatsForAgent,
  readChatForAgent,
  renameChatByAgent,
  searchChatsForAgent,
} from "./chatAgentBridge";
import { debugLog } from "./debugLog";
import { getSkillIdForToolName } from "./skillCatalog";
import { listSkillsForAgent, useSkillForAgent } from "./skillStore";

export type ToolRunRequest = {
  kind: ToolActionKind;
  path: string;
  content?: string;
  query?: string;
  new_name?: string;
  to?: string;
  ignore_case?: boolean;
  staged?: boolean;
};

export type ToolRunResult =
  | {
      ok: true;
      summary: string;
      linesAdded?: number;
      linesRemoved?: number;
      editDiffId?: string | null;
    }
  | { ok: false; error: string };

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(cmd, args);
}

export function toolKindFromName(name: string): ToolActionKind | null {
  if (getSkillIdForToolName(name)) return "skill_use";
  const def = BASIC_AGENT_TOOLS.find((t) => t.name === name);
  return def?.kind ?? null;
}

type TerminalInfo = { id: string; title: string; running: boolean };

async function runAgentToolByNameImpl(
  name: string,
  argsJson: string,
): Promise<{ kind: ToolActionKind; path: string; result: ToolRunResult }> {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(argsJson) as Record<string, unknown>;
  } catch {
    debugLog("error", "tool", `${name} — invalid JSON args`, argsJson);
    return {
      kind: "read",
      path: "?",
      result: { ok: false, error: "Invalid tool arguments JSON" },
    };
  }

  debugLog("info", "tool", `→ ${name}`, args);

  const kind = toolKindFromName(name);
  if (!kind) {
    return {
      kind: "read",
      path: "?",
      result: { ok: false, error: `Unknown tool: ${name}` },
    };
  }

  if (kind === "skill_list") {
    const entries = listSkillsForAgent();
    const summary = entries.length
      ? entries
          .map(
            (e) =>
              `- ${e.toolName} (${e.id}): ${e.name} — ${e.description}`,
          )
          .join("\n")
      : "(no skills installed — user can add skills from Shop)";
    return {
      kind,
      path: `${entries.length} skills`,
      result: { ok: true, summary: `Installed skills:\n${summary}` },
    };
  }

  const skillIdFromTool = getSkillIdForToolName(name);
  if (skillIdFromTool) {
    const out = useSkillForAgent(skillIdFromTool);
    return {
      kind: "skill_use",
      path: name,
      result: out.ok
        ? { ok: true, summary: out.summary }
        : { ok: false, error: out.error },
    };
  }

  if (kind === "chat_list") {
    const includeArchived = args.include_archived === true;
    const entries = listChatsForAgent().filter(
      (e) => includeArchived || !e.archived,
    );
    const summary = entries.length
      ? entries
          .map(
            (e) =>
              `- ${e.id}\n  title: ${e.title}\n  messages: ${e.messageCount}${e.isActive ? "\n  (active chat)" : ""}${e.archived ? "\n  archived" : ""}`,
          )
          .join("\n")
      : "(no chats)";
    return {
      kind,
      path: `${entries.length} chats`,
      result: { ok: true, summary: `Chats in ADE:\n${summary}` },
    };
  }

  if (kind === "chat_read") {
    const chatId = typeof args.chat_id === "string" ? args.chat_id.trim() : "";
    const maxMessages =
      typeof args.max_messages === "number" && Number.isFinite(args.max_messages)
        ? args.max_messages
        : 40;
    try {
      const summary = readChatForAgent(chatId, maxMessages);
      return { kind, path: chatId, result: { ok: true, summary } };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: chatId || "?",
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "chat_rename") {
    const chatId = typeof args.chat_id === "string" ? args.chat_id.trim() : "";
    const title = typeof args.title === "string" ? args.title.trim() : "";
    try {
      const summary = renameChatByAgent(chatId, title);
      return { kind, path: title || chatId, result: { ok: true, summary } };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: title || chatId || "?",
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "chat_delete") {
    const chatId = typeof args.chat_id === "string" ? args.chat_id.trim() : "";
    try {
      const summary = deleteChatByAgent(chatId);
      return { kind, path: chatId, result: { ok: true, summary } };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: chatId || "?",
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "chat_cleanup") {
    const raw = args.chat_ids;
    const chatIds = Array.isArray(raw)
      ? raw
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter(Boolean)
      : [];
    try {
      const summary = cleanupChatsByAgent(chatIds);
      return {
        kind,
        path: `${chatIds.length} chats`,
        result: { ok: true, summary },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: `${chatIds.length} chats`,
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "chat_search") {
    const query = typeof args.query === "string" ? args.query : "";
    const includeArchived = args.include_archived === true;
    try {
      const summary = searchChatsForAgent(query, includeArchived);
      return {
        kind,
        path: query.trim() || "query",
        result: { ok: true, summary },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: query.trim() || "?",
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "workspace_info") {
    try {
      let info = getWorkspaceInfoForAgent();
      if (isTauri()) {
        const root = await invoke<string>("workspace_root_path", {});
        info = { ...info, workspaceRoot: root };
      }
      const summary = formatWorkspaceInfoForAgent(info);
      return {
        kind,
        path: info.chatWorkspacePath ?? "workspace",
        result: { ok: true, summary },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        kind,
        path: "workspace",
        result: { ok: false, error: message },
      };
    }
  }

  if (kind === "run_make") {
    const target = typeof args.target === "string" ? args.target.trim() : "";
    if (target && !/^[\w.%+-]+$/.test(target)) {
      return {
        kind,
        path: target,
        result: { ok: false, error: "Invalid make target characters" },
      };
    }
    const command = target ? `make ${target}` : "make";
    if (!isTauri()) {
      return {
        kind,
        path: command,
        result: { ok: false, error: "run_make requires the Ferrite desktop app." },
      };
    }
    try {
      const output = await invoke<string>("workspace_run_command", { command });
      const clipped =
        output.length > 20_000
          ? `…${output.slice(-20_000)}`
          : output || "(no output)";
      return { kind, path: command, result: { ok: true, summary: clipped } };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { kind, path: command, result: { ok: false, error: message } };
    }
  }

  if (kind === "asset_search") {
    const path = typeof args.query === "string" ? args.query.trim() : "Asset Library";
    try {
      return { kind, path, result: { ok: true, summary: await searchAssetLibrary(args) } };
    } catch (error) {
      return { kind, path, result: { ok: false, error: String(error) } };
    }
  }

  if (kind === "web_fetch") {
    const result = await runWebTool("web_fetch", args);
    const path =
      typeof args.url === "string" ? args.url.trim() : "url";
    return { kind, path, result };
  }

  if (kind === "grep") {
    const pattern =
      typeof args.pattern === "string" ? args.pattern.trim() : "";
    const result = await runAgentTool({
      kind: "grep",
      path: typeof args.path === "string" ? args.path : ".",
      query: pattern,
      ignore_case: args.ignore_case === true,
    });
    return { kind, path: pattern || "pattern", result };
  }

  if (kind === "rename") {
    const filePath = typeof args.path === "string" ? args.path : "";
    const newName =
      typeof args.new_name === "string" ? args.new_name.trim() : "";
    const result = await runAgentTool({
      kind: "rename",
      path: filePath,
      new_name: newName,
    });
    const label =
      filePath && newName ? `${filePath} → ${newName}` : filePath || "?";
    return { kind, path: label, result };
  }

  if (kind === "move") {
    const from = typeof args.from === "string" ? args.from : "";
    const to = typeof args.to === "string" ? args.to : "";
    const result = await runAgentTool({
      kind: "move",
      path: from,
      to,
    });
    const label = from && to ? `${from} → ${to}` : from || "?";
    return { kind, path: label, result };
  }

  if (
    kind === "terminal_create" ||
    kind === "terminal_exec" ||
    kind === "terminal_read" ||
    kind === "terminal_close"
  ) {
    const result = await runTerminalTool(kind, args);
    let path = "terminal";
    if (kind === "terminal_read") {
      path =
        typeof args.terminal_id === "string" && args.terminal_id.trim()
          ? args.terminal_id.trim()
          : "latest";
    } else if (kind === "terminal_exec") {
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

  if (
    kind === "glob" ||
    kind === "diff" ||
    kind === "git_status" ||
    kind === "git_diff" ||
    kind === "git_commit"
  ) {
    const path =
      kind === "git_status"
        ? "status"
        : kind === "git_commit"
          ? typeof args.message === "string"
            ? args.message.trim()
            : "commit"
          : typeof args.path === "string"
            ? args.path
            : kind === "glob"
              ? typeof args.pattern === "string"
                ? args.pattern
                : "."
              : ".";
    const result = await runAgentTool({
      kind,
      path,
      content: typeof args.content === "string" ? args.content : undefined,
      query:
        kind === "git_commit"
          ? typeof args.message === "string"
            ? args.message
            : undefined
          : typeof args.pattern === "string"
            ? args.pattern
            : undefined,
      staged: args.staged === true,
    });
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

export async function runAgentToolByName(
  name: string,
  argsJson: string,
): Promise<{ kind: ToolActionKind; path: string; result: ToolRunResult }> {
  const t0 = performance.now();
  const out = await runAgentToolByNameImpl(name, argsJson);
  const ms = Math.round(performance.now() - t0);
  if (out.result.ok) {
    debugLog("info", "tool", `← ${name} (${ms}ms)`, {
      path: out.path,
      summaryChars: out.result.summary.length,
      preview: out.result.summary.slice(0, 500),
    });
  } else {
    debugLog("error", "tool", `← ${name} (${ms}ms)`, {
      path: out.path,
      error: out.result.error,
    });
  }
  return out;
}

async function runWebTool(
  kind: "web_fetch",
  args: Record<string, unknown>,
): Promise<ToolRunResult> {
  if (!isTauri()) {
    return {
      ok: false,
      error:
        "Web tools run in the Ferrite desktop app (Tauri), not in browser-only preview.",
    };
  }

  try {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });

    if (kind === "web_fetch") {
      const url = typeof args.url === "string" ? args.url.trim() : "";
      if (!url) return { ok: false, error: "url is required" };
      const max_chars =
        typeof args.max_chars === "number" && Number.isFinite(args.max_chars)
          ? args.max_chars
          : undefined;
      const t0 = performance.now();
      debugLog("info", "web", "invoke web_fetch", { url, max_chars });
      const summary = await invoke<string>("web_fetch", { url, max_chars });
      debugLog("info", "web", `web_fetch ok (${Math.round(performance.now() - t0)}ms)`, {
        chars: summary.length,
      });
      return { ok: true, summary };
    }

    return { ok: false, error: "Unsupported web tool" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    debugLog("error", "web", "web_fetch failed", message);
    return {
      ok: false,
      error: message,
    };
  }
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

    if (kind === "terminal_read") {
      let terminalId =
        typeof args.terminal_id === "string" ? args.terminal_id.trim() : "";
      if (!terminalId) {
        const list = await invoke<TerminalInfo[]>("terminal_list", {});
        terminalId = list[list.length - 1]?.id ?? "";
      }
      if (!terminalId) {
        return { ok: false, error: "No open terminal to read" };
      }
      const maxChars =
        typeof args.max_chars === "number" && Number.isFinite(args.max_chars)
          ? args.max_chars
          : 12_000;
      const output = await invoke<string>("terminal_read_tail", {
        id: terminalId,
        maxChars,
      });
      const clipped =
        output.length > 20_000 ? `…${output.slice(-20_000)}` : output || "(empty)";
      return {
        ok: true,
        summary: `terminal_id: ${terminalId}\n\n${clipped}`,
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
      if (isDisallowedSearchShell(command)) {
        return { ok: false, error: DISALLOWED_SEARCH_SHELL_MESSAGE };
      }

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
        focusTerminalPanel(interactiveId);
        const clipped =
          output.length > 20_000
            ? `…${output.slice(-20_000)}`
            : output || "(no output yet)";
        return {
          ok: true,
          summary: `terminal_id: ${interactiveId}\n\n${clipped}`,
        };
      }

      if (isInteractiveServerCommand(command)) {
        const title = terminalTitleForCommand(command);
        const info = await invoke<TerminalInfo>("terminal_spawn", {
          title,
          cwd: typeof args.cwd === "string" ? args.cwd : undefined,
        });
        const output = await invoke<string>("terminal_exec", {
          id: info.id,
          command,
          waitMs: waitMs ?? 900,
        });
        focusTerminalPanel(info.id);
        const clipped =
          output.length > 12_000
            ? `…${output.slice(-12_000)}`
            : output || "(server starting — watch the terminal panel for live output)";
        return {
          ok: true,
          summary: `Running in terminal "${info.title}" (id: ${info.id}). Long-lived process — live output is in the terminal panel; do not start the same server again via background shell.\n\n${clipped}`,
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
      case "create":
      case "delete": {
        if (request.kind !== "delete" && request.content == null) {
          return { ok: false, error: "content is required" };
        }
        const change = await invoke<{
          linesAdded?: number;
          linesRemoved?: number;
          editDiffId: string | null;
        }>("workspace_apply_file_change", {
          path: request.path,
          content: request.kind === "delete" ? null : request.content,
        });
        return {
          ok: true,
          summary: `${request.kind === "delete" ? "Deleted" : "Wrote"} ${request.path}`,
          ...change,
        };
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
      case "grep": {
        const pattern = request.query?.trim();
        if (!pattern) return { ok: false, error: "pattern is required" };
        const hits = await invoke<string>("workspace_grep", {
          pattern,
          path: request.path && request.path !== "." ? request.path : null,
          ignore_case: request.ignore_case === true ? true : null,
        });
        return { ok: true, summary: hits };
      }
      case "rename": {
        const newName = request.new_name?.trim();
        if (!request.path.trim()) {
          return { ok: false, error: "path is required" };
        }
        if (!newName) {
          return { ok: false, error: "new_name is required" };
        }
        const dest = await invoke<string>("workspace_rename_file", {
          path: request.path,
          new_name: newName,
        });
        return { ok: true, summary: `Renamed to ${dest}` };
      }
      case "move": {
        const to = request.to?.trim();
        if (!request.path.trim()) {
          return { ok: false, error: "from path is required" };
        }
        if (!to) return { ok: false, error: "to path is required" };
        const dest = await invoke<string>("workspace_move_file", {
          from: request.path,
          to,
        });
        return { ok: true, summary: `Moved to ${dest}` };
      }
      case "glob": {
        const pattern = request.query?.trim();
        if (!pattern) return { ok: false, error: "pattern is required" };
        const hits = await invoke<string>("workspace_glob_files", {
          pattern,
          path:
            request.path && request.path !== "." ? request.path : null,
        });
        return { ok: true, summary: hits };
      }
      case "diff": {
        if (request.content == null) {
          return { ok: false, error: "content is required" };
        }
        const diff = await invoke<string>("workspace_diff_file", {
          path: request.path,
          content: request.content,
        });
        return { ok: true, summary: diff };
      }
      case "git_status": {
        const summary = await invoke<string>("workspace_git_status", {});
        return { ok: true, summary };
      }
      case "git_diff": {
        const summary = await invoke<string>("workspace_git_diff", {
          path: request.path && request.path !== "." ? request.path : null,
          staged: request.staged === true ? true : null,
        });
        return { ok: true, summary };
      }
      case "git_commit": {
        const message = request.query?.trim();
        if (!message) return { ok: false, error: "message is required" };
        const summary = await invoke<string>("workspace_git_commit", {
          message,
          addAll: true,
        });
        return { ok: true, summary };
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
