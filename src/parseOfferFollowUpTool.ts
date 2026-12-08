import { userReplyForOffer } from "./followUpOffer";

export type ParsedOfferFollowUp = {
  question: string;
  acceptMessage: string;
};

export function parseOfferFollowUpTool(argsJson: string): ParsedOfferFollowUp | null {
  let args: { question?: unknown; on_accept?: unknown } = {};
  try {
    args = JSON.parse(argsJson) as typeof args;
  } catch {
    return null;
  }

  const question =
    typeof args.question === "string" ? args.question.trim() : "";
  if (!question || !question.endsWith("?")) return null;

  const onAccept =
    typeof args.on_accept === "string" ? args.on_accept.trim() : "";
  const acceptMessage = onAccept || userReplyForOffer(question);

  return { question, acceptMessage };
}