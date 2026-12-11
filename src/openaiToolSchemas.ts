import { BASIC_AGENT_TOOLS } from "./agentToolActions";
import { isJevActive } from "./settingsExperimental";
import { SKILL_CATALOG } from "./skillCatalog";
import { loadInstalledSkills } from "./skillStore";

export type OpenAiTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

const PARAMS: Record<string, Record<string, unknown>> = {
  read_file: {
    type: "object",
    properties: {
      path: { type: "string", description: "Relative path from project root" },
    },
    required: ["path"],
    additionalProperties: false,
  },
  edit_file: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string", description: "Full file contents after edit" },
    },
    required: ["path", "content"],
    additionalProperties: false,
  },
  create_file: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: { type: "string" },
    },
    required: ["path", "content"],
    additionalProperties: false,
  },
  delete_file: {
    type: "object",
    properties: {
      path: { type: "string" },
    },
    required: ["path"],
    additionalProperties: false,
  },
  list_directory: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: 'Directory path relative to root, e.g. "." or "src"',
      },
    },
    required: ["path"],
    additionalProperties: false,
  },
  search_files: {
    type: "object",
    properties: {
      query: { type: "string", description: "Substring or regex to search for" },
      path: {
        type: "string",
        description: "Optional subdirectory to search under",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  grep: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Regex or literal pattern (ripgrep)",
      },
      path: {
        type: "string",
        description: "File or directory under workspace root (default: whole project)",
      },
      ignore_case: {
        type: "boolean",
        description: "Case-insensitive match",
      },
    },
    required: ["pattern"],
    additionalProperties: false,
  },
  rename_file: {
    type: "object",
    properties: {
      path: { type: "string", description: "Existing file or folder" },
      new_name: {
        type: "string",
        description: "New base name only (no slashes)",
      },
    },
    required: ["path", "new_name"],
    additionalProperties: false,
  },
  move_file: {
    type: "object",
    properties: {
      from: { type: "string", description: "Source path relative to workspace" },
      to: {
        type: "string",
        description: "Destination path relative to workspace",
      },
    },
    required: ["from", "to"],
    additionalProperties: false,
  },
  create_terminal: {
    type: "object",
    properties: {
      title: {
        type: "string",
        description: "Optional tab title shown in the terminal panel",
      },
      cwd: {
        type: "string",
        description: "Optional working directory (relative to workspace root)",
      },
    },
    additionalProperties: false,
  },
  terminal_exec: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "Shell command to run in the workspace (background; no UI terminal)",
      },
      reason: {
        type: "string",
        description:
          "Short plain-language explanation shown to the user on the approval card",
      },
      destructive: {
        type: "boolean",
        description:
          "True if this command could cause irreversible harm (data loss, deleting remote resources, secrets exfil, rm -rf, force git push, dropping DBs, etc.). False for routine dev setup (npm/pnpm install, create-vite, build, test, read-only git status).",
      },
      requires_approval: {
        type: "boolean",
        description:
          "True if the user should confirm before run (ambiguous, privileged, or outside the obvious request). False for clearly safe steps that directly serve the user's ask (install deps for a new project they requested). Ignored when destructive is true — those always need approval.",
      },
      terminal_id: {
        type: "string",
        description:
          "Optional: run inside an existing interactive terminal instead of background",
      },
      wait_ms: {
        type: "number",
        description: "Reserved for long-running commands",
      },
    },
    required: ["command", "reason", "destructive", "requires_approval"],
    additionalProperties: false,
  },
  search_assets: {
    type: "object",
    properties: {
      query: { type: "string", description: "Short visual query, e.g. blue sky background.", maxLength: 160 },
      orientation: { type: "string", enum: ["landscape", "portrait", "square"] },
      limit: { type: "integer", minimum: 1, maximum: 24 },
    },
    required: ["query"],
    additionalProperties: false,
  },
  web_fetch: {
    type: "object",
    properties: {
      url: {
        type: "string",
        description: "Public http(s) URL to GET",
      },
      max_chars: {
        type: "number",
        description: "Optional max characters of text to return",
      },
    },
    required: ["url"],
    additionalProperties: false,
  },
  list_chats: {
    type: "object",
    properties: {
      include_archived: {
        type: "boolean",
        description: "Include archived chats (default false)",
      },
    },
    additionalProperties: false,
  },
  read_chat: {
    type: "object",
    properties: {
      chat_id: { type: "string", description: "Chat id from list_chats" },
      max_messages: {
        type: "number",
        description: "Optional max messages from the end (default 40)",
      },
    },
    required: ["chat_id"],
    additionalProperties: false,
  },
  rename_chat: {
    type: "object",
    properties: {
      chat_id: { type: "string" },
      title: { type: "string", description: "New chat title" },
      reason: {
        type: "string",
        description: "Short explanation shown on the user approval card",
      },
      destructive: {
        type: "boolean",
        description:
          "False for renames (reversible). True only if the title change is sensitive or misleading.",
      },
    },
    required: ["chat_id", "title", "reason", "destructive"],
    additionalProperties: false,
  },
  delete_chat: {
    type: "object",
    properties: {
      chat_id: { type: "string" },
      reason: {
        type: "string",
        description: "Short explanation shown on the user approval card",
      },
      destructive: {
        type: "boolean",
        description:
          "True — deleting a chat is permanent and cannot be undone.",
      },
    },
    required: ["chat_id", "reason", "destructive"],
    additionalProperties: false,
  },
  cleanup_chats: {
    type: "object",
    properties: {
      chat_ids: {
        type: "array",
        items: { type: "string" },
        description: "Chat ids to delete (from list_chats)",
      },
      reason: {
        type: "string",
        description: "Why these chats should be removed (shown on approval card)",
      },
      destructive: {
        type: "boolean",
        description:
          "True — bulk chat deletion is permanent and cannot be undone.",
      },
    },
    required: ["chat_ids", "reason", "destructive"],
    additionalProperties: false,
  },
  close_terminal: {
    type: "object",
    properties: {
      terminal_id: {
        type: "string",
        description:
          "Terminal id to close (from create_terminal or terminal_exec). If omitted, closes the most recently opened terminal unless close_all is true.",
      },
      close_all: {
        type: "boolean",
        description: "When true, close every open terminal session.",
      },
    },
    additionalProperties: false,
  },
  list_skills: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  read_terminal: {
    type: "object",
    properties: {
      terminal_id: {
        type: "string",
        description: "Terminal id (default: most recently opened)",
      },
      max_chars: {
        type: "number",
        description: "Max characters of scrollback (default 12000)",
      },
    },
    additionalProperties: false,
  },
  run_make: {
    type: "object",
    properties: {
      target: {
        type: "string",
        description: "Optional make target (e.g. build, test)",
      },
      reason: {
        type: "string",
        description: "Shown on the approval card",
      },
      destructive: { type: "boolean" },
      requires_approval: { type: "boolean" },
    },
    required: ["reason", "destructive", "requires_approval"],
    additionalProperties: false,
  },
  glob_files: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: 'Glob such as **/*.tsx or *.json',
      },
      path: {
        type: "string",
        description: "Optional subdirectory under chat folder",
      },
    },
    required: ["pattern"],
    additionalProperties: false,
  },
  diff_file: {
    type: "object",
    properties: {
      path: { type: "string" },
      content: {
        type: "string",
        description: "Proposed full file contents",
      },
    },
    required: ["path", "content"],
    additionalProperties: false,
  },
  git_status: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  git_diff: {
    type: "object",
    properties: {
      path: { type: "string", description: "Optional path filter" },
      staged: {
        type: "boolean",
        description: "If true, diff staged changes only",
      },
    },
    additionalProperties: false,
  },
  git_commit: {
    type: "object",
    properties: {
      message: { type: "string", description: "Commit message" },
      reason: {
        type: "string",
        description: "Shown on the approval card",
      },
      destructive: {
        type: "boolean",
        description: "False for normal commits; true only for risky history rewrites",
      },
    },
    required: ["message", "reason", "destructive"],
    additionalProperties: false,
  },
  get_workspace_info: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  search_chats: {
    type: "object",
    properties: {
      query: { type: "string", description: "Substring to match in titles/messages" },
      include_archived: { type: "boolean" },
    },
    required: ["query"],
    additionalProperties: false,
  },
  jev_context: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description:
          "Short focus for TypeSafe Jev file selection (feature, paths, symbols). Different from the user's message when you pivot mid-turn.",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
};

function installedSkillTools(): OpenAiTool[] {
  const installedIds = new Set(loadInstalledSkills().map((s) => s.id));
  return SKILL_CATALOG.filter((s) => installedIds.has(s.id)).map((skill) => ({
    type: "function" as const,
    function: {
      name: skill.toolName,
      description: `Load and follow the "${skill.name}" skill. ${skill.description}`,
      parameters: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
    },
  }));
}

export function openAiToolsForAde(): OpenAiTool[] {
  const workspace = BASIC_AGENT_TOOLS.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: PARAMS[tool.name] ?? {
        type: "object",
        properties: {},
      },
    },
  }));

  return [
    ...workspace,
    ...installedSkillTools(),
    {
      type: "function",
      function: {
        name: "offer_plan",
        description:
          "Required before write_plan: show the green plan approval card (Generate plan for …) and wait for the user to accept. Use when scaffolding a large project, many moving parts, or you need structured thinking — not for small fixes. Always call offer_plan before write_plan, even if the user asked for a plan in chat.",
        parameters: {
          type: "object",
          properties: {
            topic: {
              type: "string",
              description:
                "Short label for the plan, e.g. “SaaS dashboard MVP” or “Auth refactor”",
            },
            reason: {
              type: "string",
              description:
                "One sentence on why a plan helps (shown on the card). Optional.",
            },
          },
          required: ["topic"],
          additionalProperties: false,
        },
      },
    },
    {
      type: "function",
      function: {
        name: "write_plan",
        description:
          "Write or update the project plan in the right-hand Plan panel (markdown). Only after the user accepted offer_plan on the green plan card. Never call before offer_plan approval. Use complete:true on the final call when the plan is finished.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "Plan title in the panel header" },
            emoji: {
              type: "string",
              description: "Single emoji icon for the panel header",
            },
            markdown: {
              type: "string",
              description: "Full plan body in GitHub-flavored Markdown",
            },
            complete: {
              type: "boolean",
              description:
                "True when the plan is final and the Build It! button should appear",
            },
          },
          required: ["title", "markdown"],
          additionalProperties: false,
        },
      },
    },
    ...(isJevActive()
      ? [
          {
            type: "function" as const,
            function: {
              name: "jev_context",
              description:
                "TypeSafe Jev: fetch token-optimized workspace file snippets for a focus query. Use when automatic per-message Jev context is not enough or your sub-task needs different files. Read-only; prefer existing injected Jev context first.",
              parameters: PARAMS.jev_context,
            },
          },
        ]
      : []),
    {
      type: "function",
      function: {
        name: "offer_follow_up",
        description:
          "Register one closing yes/no question the user can accept with Tab. Call at most once per assistant reply when suggesting a concrete next step.",
        parameters: {
          type: "object",
          properties: {
            question: {
              type: "string",
              description:
                "Short permission question shown in chat; must end with ?",
            },
            on_accept: {
              type: "string",
              description:
                "Optional exact user message sent when they press Tab (default: a short yes)",
            },
          },
          required: ["question"],
          additionalProperties: false,
        },
      },
    },
  ];
}