import type { IconSvgElement } from "@hugeicons/react";
import {
  Cancel01Icon,
  ComputerTerminal01Icon,
  FileAddIcon,
  FileEditIcon,
  FileMinusIcon,
  FileSearchIcon,
  FileViewIcon,
  Folder01Icon,
  PlayIcon,
} from "@hugeicons/core-free-icons";

/** File / workspace tools the agent can invoke (UI + future backend). */
export const TOOL_ACTION_KINDS = [
  "read",
  "edit",
  "create",
  "delete",
  "list",
  "search",
  "terminal_create",
  "terminal_exec",
  "terminal_close",
] as const;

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
    description: "Search file contents or names under a path.",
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
      "Run a shell command in the workspace (background), including curl/npm/git/tests. User approves via a card unless Allow Always. Prefer this over telling the user to run commands manually.",
  },
  {
    kind: "terminal_close",
    name: "close_terminal",
    description:
      "Close one terminal session by id, or close all open terminals. Kills the shell process and removes the tab.",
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
  terminal_create: { verb: "Terminal", icon: ComputerTerminal01Icon },
  terminal_exec: { verb: "Run", icon: PlayIcon },
  terminal_close: { verb: "Close terminal", icon: Cancel01Icon },
};

export function toolActionLabel(kind: ToolActionKind, path: string): string {
  if (kind === "terminal_create" && path) {
    return `Terminal — ${path}`;
  }
  if (kind === "terminal_exec") {
    return `Run ${path}`;
  }
  if (kind === "terminal_close") {
    return path === "all" ? "Close all terminals" : `Close ${path}`;
  }
  return `${META[kind].verb} ${path}`;
}

export function toolActionIcon(kind: ToolActionKind): IconSvgElement {
  return META[kind].icon;
}

export function isToolActionKind(value: string): value is ToolActionKind {
  return (TOOL_ACTION_KINDS as readonly string[]).includes(value);
}