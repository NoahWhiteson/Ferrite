import type {
  AssistantCommandApprovalPart,
  AssistantPart,
  AssistantToolPart,
} from "./chatStore";

export type TextSegment = { type: "text"; part: Extract<AssistantPart, { type: "text" }> };
export type ToolsSegment = { type: "tools"; parts: AssistantToolPart[] };
export type ApprovalSegment = {
  type: "approval";
  part: AssistantCommandApprovalPart;
};

export type AssistantSegment = TextSegment | ToolsSegment | ApprovalSegment;

/** Merge back-to-back tool parts so the UI can collapse them as one block. */
export function segmentAssistantParts(parts: AssistantPart[]): AssistantSegment[] {
  const segments: AssistantSegment[] = [];
  let toolRun: AssistantToolPart[] = [];

  const flushTools = () => {
    if (toolRun.length === 0) return;
    segments.push({ type: "tools", parts: toolRun });
    toolRun = [];
  };

  for (const part of parts) {
    if (part.type === "tool") {
      toolRun.push(part);
    } else if (part.type === "command_approval") {
      flushTools();
      segments.push({ type: "approval", part });
    } else {
      flushTools();
      segments.push({ type: "text", part });
    }
  }
  flushTools();

  return segments;
}