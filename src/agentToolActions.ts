import type { IconSvgElement } from "@hugeicons/react";
import {
  Cancel01Icon,
  Chat01Icon,
  ComputerTerminal01Icon,
  FileAddIcon,
  FileEditIcon,
  FileMinusIcon,
  FileSearchIcon,
  FileViewIcon,
  FloorPlanIcon,
  Folder01Icon,
  FolderFileStorageIcon,
  GlobeIcon,
  PlayIcon,
  Search01Icon,
  TextIcon,
} from "@hugeicons/core-free-icons";

/** File / workspace tools the agent can invoke (UI + future backend). */
export const TOOL_ACTION_KINDS = [
  "read",
  "edit",
  "create",
  "delete",
  "list",
  "search",
  "grep",
  "rename",
  "move",
  "terminal_create",
  "terminal_exec",
  "terminal_read",
  "terminal_close",
  "glob",
  "diff",
  "git_status",
  "git_diff",
  "git_commit",
  "run_make",
  "workspace_info",
  "web_fetch",
  "web_search",
  "asset_search",
  "chat_list",
  "chat_read",
  "chat_rename",
  "chat_delete",
  "chat_cleanup",
  "chat_search",
  "skill_list",
  "skill_use",
  "plan",
  "jev",
] as const;
/** skill_use is invoked via per-skill tool names from the catalog (e.g. design_skill). */

export type ToolActionKind = (typeof TOOL_ACTION_KINDS)[number];

export type AgentToolDefinition = {
  kind: ToolActionKind;
  /** Stable id for model / RPC (snake_case). */
  name: string;
  description: string;
};

export const BASIC_AGENT_TOOLS: AgentToolDefinition[] = [
  {
    kind: "read",
    name: "read_file",
    description: "Read the contents of a file at the given path.",
  },
  {
    kind: "edit",
    name: "edit_file",
    description: "Apply edits to an existing file.",
  },
  {
    kind: "create",
    name: "create_file",
    description: "Create a new file with the given content.",
  },
  {
    kind: "delete",
    name: "delete_file",
    description: "Delete a file at the given path.",
  },
  {
    kind: "list",
    name: "list_directory",
    description: "List files and folders in a directory.",
  },
  {
    kind: "search",
    name: "search_files",
    description: "Search file contents or names in the workspace (not the public web).",
  },
  {
    kind: "grep",
    name: "grep",
    description:
      "Ripgrep-style search in the workspace (regex). Returns path:line:content hits. Uses ripgrep when installed.",
  },
  {
    kind: "rename",
    name: "rename_file",
    description: "Rename a file or folder in place (new name only, same directory).",
  },
  {
    kind: "move",
    name: "move_file",
    description: "Move or rename a file/folder to a new relative path (creates parent dirs).",
  },
  {
    kind: "asset_search",
    name: "search_assets",
    description: "Search Ferrite’s curated image library for website heroes, backgrounds, and visuals. Returns ranked URLs, dimensions, descriptions, and tags.",
  },
  {
    kind: "web_fetch",
    name: "web_fetch",
    description:
      "GET a public https URL (HTML→text). Search phrases and duckduckgo.com/?q= URLs are resolved to search results, not raw SERP HTML.",
  },
  {
    kind: "chat_list",
    name: "list_chats",
    description:
      "List chats in the Ferrite sidebar (id, title, message count, archived). Use before read_chat when you need another thread.",
  },
  {
    kind: "chat_read",
    name: "read_chat",
    description:
      "Read messages from a chat by id (includes user + assistant text). Use for context from past conversations.",
  },
  {
    kind: "chat_rename",
    name: "rename_chat",
    description:
      "Rename a sidebar chat. Requires user approval on the approval card.",
  },
  {
    kind: "chat_delete",
    name: "delete_chat",
    description:
      "Permanently delete one sidebar chat. Requires user approval on the approval card.",
  },
  {
    kind: "chat_cleanup",
    name: "cleanup_chats",
    description:
      "Permanently delete multiple sidebar chats in one step (e.g. empty, stale, or duplicate threads). Shows a single approval card listing all chats. Call list_chats first to pick ids. Never delete the active chat unless the user asked to.",
  },
  {
    kind: "terminal_create",
    name: "create_terminal",
    description:
      "Open a new interactive shell terminal in the workspace (visible to the user in the terminal panel).",
  },
  {
    kind: "terminal_exec",
    name: "terminal_exec",
    description:
      "Run a shell command in the workspace. Dev servers and long-running processes open in the visible terminal panel; other commands run in the background. Set destructive and requires_approval. Prefer this over telling the user to run commands manually.",
  },
  {
    kind: "terminal_read",
    name: "read_terminal",
    description:
      "Read recent output from an open interactive terminal (by id, or the latest if omitted). Use after starting a dev server to see logs without asking the user.",
  },
  {
    kind: "run_make",
    name: "run_make",
    description:
      "Run GNU make in the chat workspace (optional target). Set destructive and requires_approval like terminal_exec.",
  },
  {
    kind: "glob",
    name: "glob_files",
    description:
      "List files matching a glob under a directory (e.g. **/*.tsx, *.json). Skips node_modules and .git.",
  },
  {
    kind: "diff",
    name: "diff_file",
    description:
      "Unified diff between a file on disk and proposed full file content (before edit_file).",
  },
  {
    kind: "git_status",
    name: "git_status",
    description: "Git short status for the chat workspace (read-only).",
  },
  {
    kind: "git_diff",
    name: "git_diff",
    description:
      "Git diff in the chat workspace. Optional path filter; staged for index-only changes.",
  },
  {
    kind: "git_commit",
    name: "git_commit",
    description:
      "Stage all changes and git commit with a message. Requires user approval. destructive false for normal feature commits.",
  },
  {
    kind: "workspace_info",
    name: "get_workspace_info",
    description:
      "Current chat folder path, active chat id/title, and project id (ground truth for tool paths).",
  },
  {
    kind: "chat_search",
    name: "search_chats",
    description:
      "Search sidebar chat titles and user messages by substring (returns ids and titles).",
  },
  {
    kind: "terminal_close",
    name: "close_terminal",
    description:
      "Close one terminal session by id, or close all open terminals. Kills the shell process and removes the tab.",
  },
  {
    kind: "skill_list",
    name: "list_skills",
    description:
      "List installed Shop skills and their tool names (e.g. design_skill).",
  },
];

const META: Record<
  ToolActionKind,
  { verb: string; icon: IconSvgElement }
> = {
  read: { verb: "Read", icon: FileViewIcon },
  edit: { verb: "Edit", icon: FileEditIcon },
  create: { verb: "Create", icon: FileAddIcon },
  delete: { verb: "Delete", icon: FileMinusIcon },
  list: { verb: "List", icon: Folder01Icon },
  search: { verb: "Search", icon: FileSearchIcon },
  grep: { verb: "Grep", icon: TextIcon },
  rename: { verb: "Rename", icon: FileEditIcon },
  move: { verb: "Move", icon: FolderFileStorageIcon },
  web_fetch: { verb: "Fetch", icon: GlobeIcon },
  web_search: { verb: "Web search", icon: Search01Icon },
  asset_search: { verb: "Search assets", icon: FileSearchIcon },
  terminal_create: { verb: "Terminal", icon: ComputerTerminal01Icon },
  terminal_exec: { verb: "Run", icon: PlayIcon },
  terminal_read: { verb: "Read terminal", icon: ComputerTerminal01Icon },
  terminal_close: { verb: "Close terminal", icon: Cancel01Icon },
  glob: { verb: "Glob", icon: FileSearchIcon },
  diff: { verb: "Diff", icon: FileEditIcon },
  git_status: { verb: "Git status", icon: TextIcon },
  git_diff: { verb: "Git diff", icon: TextIcon },
  git_commit: { verb: "Git commit", icon: TextIcon },
  run_make: { verb: "Make", icon: PlayIcon },
  workspace_info: { verb: "Workspace", icon: Folder01Icon },
  chat_list: { verb: "Chats", icon: Chat01Icon },
  chat_search: { verb: "Search chats", icon: Chat01Icon },
  chat_read: { verb: "Read chat", icon: Chat01Icon },
  chat_rename: { verb: "Rename chat", icon: Chat01Icon },
  chat_delete: { verb: "Delete chat", icon: Chat01Icon },
  chat_cleanup: { verb: "Remove chats", icon: Chat01Icon },
  skill_list: { verb: "Skills", icon: Folder01Icon },
  skill_use: { verb: "Use skill", icon: FileViewIcon },
  plan: { verb: "Plan", icon: FloorPlanIcon },
  jev: { verb: "Jev", icon: FileSearchIcon },
};

export function toolActionLabel(kind: ToolActionKind, path: string): string {
  if (kind === "grep") {
    return `Grep — ${path}`;
  }
  if (kind === "rename" || kind === "move") {
    return path;
  }
  if (kind === "web_search") {
    return `Web search — ${path}`;
  }
  if (kind === "asset_search") return `Search assets — ${path}`;
  if (kind === "web_fetch") {
    return `Fetch ${path}`;
  }
  if (kind === "chat_read" || kind === "chat_rename" || kind === "chat_delete") {
    return path;
  }
  if (kind === "chat_list") {
    return path || "All chats";
  }
  if (kind === "chat_cleanup") {
    return path;
  }
  if (kind === "terminal_create" && path) {
    return `Terminal — ${path}`;
  }
  if (kind === "terminal_exec" || kind === "run_make") {
    return `Run ${path}`;
  }
  if (kind === "terminal_read") {
    return path || "terminal output";
  }
  if (kind === "git_commit") {
    return path || "commit";
  }
  if (kind === "chat_search") {
    return path || "chats";
  }
  if (kind === "workspace_info") {
    return "Workspace info";
  }
  if (kind === "terminal_close") {
    return path === "all" ? "Close all terminals" : `Close ${path}`;
  }
  if (kind === "skill_list") {
    return path || "Installed skills";
  }
  if (kind === "skill_use") {
    return path || "Skill";
  }
  if (kind === "plan") {
    return path || "Writing plan";
  }
  if (kind === "jev") {
    return path ? `Jev — ${path}` : "Jev context";
  }
  return `${META[kind].verb} ${path}`;
}

export function toolActionIcon(kind: ToolActionKind): IconSvgElement {
  return META[kind].icon;
}

export function isToolActionKind(value: string): value is ToolActionKind {
  return (TOOL_ACTION_KINDS as readonly string[]).includes(value);
}