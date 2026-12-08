import type {
  AssistantCommandApprovalPart,
  AssistantFollowUpOfferPart,
  AssistantPlanOfferPart,
  AssistantPart,
  AssistantToolPart,
} from "./chatStore";

export type TextSegment = { type: "text"; part: Extract<AssistantPart, { type: "text" }> };
export type ToolsSegment = { type: "tools"; parts: AssistantToolPart[] };
export type ApprovalSegment = {
  type: "approval";
  part: AssistantCommandApprovalPart;
};
export type FollowUpOfferSegment = {
  type: "follow_up_offer";
  part: AssistantFollowUpOfferPart;
};

export type PlanOfferSegment = {
  type: "plan_offer";
  part: AssistantPlanOfferPart;
};

export type AssistantSegment =
  | TextSegment
  | ToolsSegment
  | ApprovalSegment
  | FollowUpOfferSegment
  | PlanOfferSegment;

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
    } else if (part.type === "follow_up_offer") {
      flushTools();
      segments.push({ type: "follow_up_offer", part });
    } else if (part.type === "plan_offer") {
      flushTools();
      segments.push({ type: "plan_offer", part });
    } else if (part.type === "plan") {
      /* Rendered in the plan side panel only */
    } else if (part.type === "text") {
      flushTools();
      if (part.content.trim()) {
        segments.push({ type: "text", part });
      }
    }
  }
  flushTools();

  return segments;
}