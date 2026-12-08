import type { ToolActionKind } from "./agentToolActions";
import { isToolActionKind } from "./agentToolActions";

export type DemoStep =
  | { type: "text"; content: string }
  | {
      type: "tool";
      kind: ToolActionKind;
      path: string;
      durationMs: number;
    };

const TOOL_MS = 1000;

function tool(
  kind: ToolActionKind,
  path: string,
  durationMs = TOOL_MS,
): DemoStep {
  return { type: "tool", kind, path, durationMs };
}

function text(content: string): DemoStep {
  return { type: "text", content };
}

/** Map loose keywords in the user message to a demo tool branch. */
function primaryIntent(userText: string): ToolActionKind | null {
  const t = userText.toLowerCase();
  if (/\b(delete|remove|unlink)\b/.test(t)) return "delete";
  if (/\b(create|write|new file|touch)\b/.test(t)) return "create";
  if (/\b(edit|patch|update|modify)\b/.test(t)) return "edit";
  if (/\b(list|ls|dir|directory)\b/.test(t)) return "list";
  if (/\b(search|find|grep|rg)\b/.test(t)) return "search";
  if (/\b(read|view|open|show)\b/.test(t)) return "read";
  const token = t.match(
    /\b(read|edit|create|delete|list|search)\b/,
  )?.[1];
  return token && isToolActionKind(token) ? token : null;
}

/** Scripted assistant turn until the model streams real tool calls. */
export function demoStepsForMessage(userText: string): DemoStep[] {
  const intent = primaryIntent(userText);

  const steps: DemoStep[] = [
    text("I'll inspect the project entry point first."),
    tool("read", "main.py", 1100),
    text("Boot path looks normal — Vite + React into Tauri."),
  ];

  switch (intent) {
    case "edit":
      steps.push(
        text("Patching the chat UI hookup next."),
        tool("edit", "src/ChatView.tsx", 1400),
        text("Edit saved. Hot reload should pick it up."),
      );
      break;
    case "create":
      steps.push(
        text("Creating a small helper module."),
        tool("create", "src/agentTools.ts", 1300),
        text("Created `src/agentTools.ts`."),
      );
      break;
    case "delete":
      steps.push(
        text("Removing the file you pointed at."),
        tool("delete", "tmp/scratch.txt", 900),
        text("Deleted `tmp/scratch.txt`."),
      );
      break;
    case "list":
      steps.push(
        text("Listing that folder."),
        tool("list", "src", 850),
        text("`src` has components, hooks, and the chat store."),
      );
      break;
    case "search":
      steps.push(
        text("Searching the repo for matches."),
        tool("search", "ToolActionCard", 1200),
        text("Found hits in `ToolActionCard.tsx` and `agentToolActions.ts`."),
      );
      break;
    case "read":
      steps.push(
        text("Pulling the file you asked for."),
        tool("read", "src/App.tsx", 950),
        text("That's your shell layout and chat routing."),
      );
      break;
    default:
      steps.push(
        text(
          "I can read, edit, create, delete, list directories, or search files — say which path to use.",
        ),
      );
      break;
  }

  return steps;
}