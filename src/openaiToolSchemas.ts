import { BASIC_AGENT_TOOLS } from "./agentToolActions";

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
    required: ["command", "reason"],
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
};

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