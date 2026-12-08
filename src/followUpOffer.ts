import type { AssistantFollowUpOfferPart, ChatMessage } from "./chatStore";

const OFFER_START =
  /^(?:want me to|should i|shall i|would you like me to|can i|could i|need me to|do you want me to)\b/i;

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .trim();
}

function plainOfferText(text: string): string {
  let s = stripInlineMarkdown(text);
  s = s.replace(/^#{1,6}\s+/, "").trim();
  s = s.replace(/^>\s+/, "").trim();
  s = s.replace(/^[-*+]\s+/, "").trim();
  return s;
}

export function isFollowUpOffer(paragraph: string): boolean {
  const plain = plainOfferText(paragraph);
  return plain.endsWith("?") && OFFER_START.test(plain);
}

function trailingQuestionSentence(block: string): string | null {
  const text = block.trimEnd();
  const q = text.lastIndexOf("?");
  if (q === -1) return null;

  let start = q;
  while (start > 0) {
    const ch = text[start - 1];
    if (ch === "\n") break;
    if (ch === "." || ch === "!" || ch === "?") {
      if (ch === "." && start >= 2 && /\d/.test(text[start - 2]!)) {
        start--;
        continue;
      }
      break;
    }
    start--;
  }

  const sentence = text.slice(start, q + 1).trim();
  return sentence || null;
}

function extractOfferFromBlock(block: string): { body: string; offer: string | null } {
  const trimmed = block.trimEnd();
  if (!trimmed) return { body: block, offer: null };

  if (isFollowUpOffer(trimmed)) {
    return { body: "", offer: trimmed };
  }

  const lines = trimmed.split("\n");
  const lastLine = lines[lines.length - 1]?.trim() ?? "";
  if (lines.length > 1 && lastLine && isFollowUpOffer(lastLine)) {
    const body = lines.slice(0, -1).join("\n").trimEnd();
    return { body, offer: lastLine };
  }

  const sentence = trailingQuestionSentence(trimmed);
  if (sentence && isFollowUpOffer(sentence)) {
    let body = trimmed.slice(0, trimmed.length - sentence.length).trimEnd();
    body = body.replace(/[.!]\s*$/, "").trimEnd();
    return { body, offer: sentence };
  }

  return { body: block, offer: null };
}

/** User message to send when accepting a follow-up offer (Tab). */
export function userReplyForOffer(offer: string): string {
  const plain = plainOfferText(offer).replace(/\?+$/, "").trim();

  let m = plain.match(/^want me to\s+(.+)$/i);
  if (m) {
    const action = m[1].trim();
    const lower =
      action.length > 0
        ? `${action.charAt(0).toLowerCase()}${action.slice(1)}`
        : action;
    return `Yes — ${lower}.`;
  }

  m = plain.match(/^should i\s+(.+)$/i);
  if (m) {
    const action = m[1].trim();
    return `Yes, ${action.charAt(0).toLowerCase()}${action.slice(1)}.`;
  }

  m = plain.match(/^would you like me to\s+(.+)$/i);
  if (m) {
    const action = m[1].trim();
    return `Yes, please ${action.charAt(0).toLowerCase()}${action.slice(1)}.`;
  }

  m = plain.match(/^(?:can i|could i|shall i)\s+(.+)$/i);
  if (m) {
    const action = m[1].trim();
    return `Yes, ${action.charAt(0).toLowerCase()}${action.slice(1)}.`;
  }

  return "Yes, let's do that.";
}

export type LatestFollowUp = {
  messageId: string;
  partId: string;
  offer: string;
  reply: string;
};

export function splitTrailingFollowUpOffer(content: string): {
  body: string;
  offer: string | null;
} {
  const trimmed = content.trimEnd();
  if (!trimmed) return { body: content, offer: null };

  const paragraphs = trimmed.split(/\n\n+/);
  const lastPara = paragraphs[paragraphs.length - 1]?.trim() ?? "";
  const { body: lastBody, offer } = extractOfferFromBlock(lastPara);

  if (!offer) return { body: content, offer: null };

  const head = paragraphs.slice(0, -1).join("\n\n");
  const body = [head, lastBody].filter((s) => s.trim()).join("\n\n");
  return { body, offer: plainOfferText(offer) };
}

export function latestFollowUpInThread(
  messages: ChatMessage[],
  streamingTextPartId: string | null,
): LatestFollowUp | null {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant") return null;

  const offerParts = last.parts.filter(
    (p): p is AssistantFollowUpOfferPart => p.type === "follow_up_offer",
  );
  const offerPart = offerParts[offerParts.length - 1];
  if (offerPart) {
    return {
      messageId: last.id,
      partId: offerPart.id,
      offer: offerPart.question,
      reply: offerPart.acceptMessage,
    };
  }

  if (streamingTextPartId) return null;

  const textParts = last.parts.filter((p) => p.type === "text");
  const lastText = textParts[textParts.length - 1];
  if (!lastText || lastText.type !== "text") return null;

  const { offer } = splitTrailingFollowUpOffer(lastText.content);
  if (!offer) return null;

  return {
    messageId: last.id,
    partId: lastText.id,
    offer,
    reply: userReplyForOffer(offer),
  };
}