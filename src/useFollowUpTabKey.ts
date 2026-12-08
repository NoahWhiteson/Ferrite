import { useEffect, useRef } from "react";
import type { LatestFollowUp } from "./followUpOffer";

type Params = {
  enabled: boolean;
  latestFollowUp: LatestFollowUp | null;
  /** Composer draft — when non-empty, Tab keeps normal focus behavior. */
  composerDraft: string;
  onAccept: (reply: string) => void;
};

function isTypingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) {
    return (target.textContent ?? "").trim().length > 0;
  }
  if (target instanceof HTMLTextAreaElement) {
    return target.value.trim().length > 0;
  }
  if (target instanceof HTMLInputElement) {
    const t = target.type;
    if (
      t === "button" ||
      t === "submit" ||
      t === "checkbox" ||
      t === "radio"
    ) {
      return false;
    }
    return target.value.trim().length > 0;
  }
  if (target instanceof HTMLSelectElement) return true;
  return false;
}

export function useFollowUpTabKey({
  enabled,
  latestFollowUp,
  composerDraft,
  onAccept,
}: Params) {
  const offerRef = useRef<LatestFollowUp | null>(null);
  const acceptRef = useRef(onAccept);
  const draftRef = useRef(composerDraft);

  offerRef.current = latestFollowUp;
  acceptRef.current = onAccept;
  draftRef.current = composerDraft;

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }

      const offer = offerRef.current;
      if (!offer) return;

      if (draftRef.current.trim().length > 0) return;
      if (isTypingInField(e.target)) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      acceptRef.current(offer.reply);
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled]);
}