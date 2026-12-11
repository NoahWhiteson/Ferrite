import { BASIC_AGENT_TOOLS } from "./agentToolActions";
import { isJevActive } from "./settingsExperimental";
import { SKILL_CATALOG } from "./skillCatalog";
import { loadInstalledSkills } from "./skillStore";

export type CatalogTool = {
  name: string;
  description: string;
};

export type AgentToolGroup = {
  id: string;
  title: string;
  description: string;
  tools: CatalogTool[];
};

const GROUP_TOOL_NAMES: Array<{
  id: string;
  title: string;
  description: string;
  names: string[];
}> = [
  {
    id: "workspace",
    title: "Workspace files",
    description: "Read, write, search, and organize files in the chat folder.",
    names: [
      "read_file",
      "edit_file",
      "create_file",
      "delete_file",
      "list_directory",
      "search_files",
      "grep",
      "rename_file",
      "move_file",
      "glob_files",
      "diff_file",
      "get_workspace_info",
    ],
  },
  {
    id: "terminal",
    title: "Terminal",
    description: "Interactive shells and background commands (with approval when required).",
    names: [
      "create_terminal",
      "terminal_exec",
      "read_terminal",
      "close_terminal",
      "run_make",
    ],
  },
  {
    id: "git",
    title: "Git",
    description: "Inspect and commit changes in the chat workspace.",
    names: ["git_status", "git_diff", "git_commit"],
  },
  {
    id: "web",
    title: "Web",
    description: "Fetch URLs and optional live search (pipeline + web_fetch).",
    names: ["web_fetch"],
  },
  {
    id: "chats",
    title: "Chats",
    description: "Other Ferrite sidebar threads (list, read, rename, delete).",
    names: [
      "list_chats",
      "read_chat",
      "search_chats",
      "rename_chat",
      "delete_chat",
      "cleanup_chats",
    ],
  },
  {
    id: "skills",
    title: "Skills & follow-ups",
    description: "Shop skills and in-chat Tab follow-up offers.",
    names: ["search_assets", "list_skills", "offer_follow_up", "offer_plan", "write_plan"],
  },
];

function toolByName(name: string): CatalogTool | null {
  const found = BASIC_AGENT_TOOLS.find((t) => t.name === name);
  if (found) return { name: found.name, description: found.description };
  if (name === "offer_follow_up") {
    return {
      name: "offer_follow_up",
      description:
        "Register a yes/no follow-up the user can accept with Tab (at most once per reply).",
    };
  }
  if (name === "offer_plan") {
    return {
      name: "offer_plan",
      description:
        "Offer to generate a structured project plan (approval card in chat).",
    };
  }
  if (name === "write_plan") {
    return {
      name: "write_plan",
      description:
        "Write markdown plan content in the Plan side panel (title, emoji, body).",
    };
  }
  if (name === "jev_context") {
    return {
      name: "jev_context",
      description:
        "TypeSafe Jev: focused workspace snippets for a query (Experimental; only when Jev is enabled).",
    };
  }
  return null;
}

export function getAgentToolGroups(): AgentToolGroup[] {
  const workspaceNames = [
    ...GROUP_TOOL_NAMES.find((g) => g.id === "workspace")!.names,
    ...(isJevActive() ? (["jev_context"] as const) : []),
  ];

  const groups: AgentToolGroup[] = GROUP_TOOL_NAMES.map((g) => ({
    id: g.id,
    title: g.title,
    description: g.description,
    tools: (g.id === "workspace" ? workspaceNames : g.names)
      .map((name) => toolByName(name))
      .filter((t): t is CatalogTool => t !== null),
  }));

  const installed = loadInstalledSkills();
  const skillTools: CatalogTool[] = SKILL_CATALOG.filter((s) =>
    installed.some((i) => i.id === s.id),
  ).map((s) => ({
    name: s.toolName,
    description: `${s.name} — ${s.description}`,
  }));

  const skillsGroup = groups.find((g) => g.id === "skills");
  if (skillsGroup && skillTools.length) {
    skillsGroup.tools = [...skillsGroup.tools, ...skillTools];
  }

  return groups;
}

export function countCatalogTools(): number {
  return getAgentToolGroups().reduce((n, g) => n + g.tools.length, 0);
}