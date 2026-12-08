import type {
  AssistantPlanOfferPart,
  AssistantPlanPart,
  ChatMessage,
} from "./chatStore";

export type ActivePlanRef = {
  assistantMessageId: string;
  part: AssistantPlanPart;
};

export function latestPlanOfferInMessages(
  messages: ChatMessage[],
): AssistantPlanOfferPart | null {
  let last: AssistantPlanOfferPart | null = null;
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const p of m.parts) {
      if (p.type === "plan_offer") last = p;
    }
  }
  return last;
}

/** write_plan is allowed only after the user accepted the latest plan offer card. */
export function isPlanWriteUnlocked(messages: ChatMessage[]): boolean {
  return latestPlanOfferInMessages(messages)?.status === "accepted";
}

export function findActivePlanInMessages(
  messages: ChatMessage[],
): ActivePlanRef | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.role !== "assistant") continue;
    for (let j = m.parts.length - 1; j >= 0; j -= 1) {
      const p = m.parts[j];
      if (p.type !== "plan") continue;
      if (p.built) continue;
      return { assistantMessageId: m.id, part: p };
    }
  }
  return null;
}