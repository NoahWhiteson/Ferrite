import { useCallback, useState } from "react";
import { MovingBorderCard } from "./components/MovingBorderCard";
import type { AssistantPlanOfferPart } from "./chatStore";
import type { PlanOfferDecision } from "./planOffer";

type Props = {
  part: AssistantPlanOfferPart;
  onDecide: (decision: PlanOfferDecision) => void;
};

export function PlanOfferCard({ part, onDecide }: Props) {
  const pending = part.status === "pending";
  const [submitting, setSubmitting] = useState(false);

  const decide = useCallback(
    (decision: PlanOfferDecision) => {
      if (!pending || submitting) return;
      setSubmitting(true);
      onDecide(decision);
    },
    [onDecide, pending, submitting],
  );

  return (
    <MovingBorderCard
      active={pending}
      plan
      className="plan-offer-card"
      innerClassName="plan-offer-card__surface"
    >
      <div className="plan-offer-card__copy">
        <p className="plan-offer-card__headline">Generate plan for</p>
        <p className="plan-offer-card__topic">{part.topic}</p>
      </div>
      {part.reason.trim() ? (
        <p className="plan-offer-card__reason">{part.reason}</p>
      ) : null}
      {!pending ? (
        <p className="plan-offer-card__resolved">
          {part.status === "accepted" ? "Plan generation accepted" : "Declined"}
        </p>
      ) : null}
      {pending ? (
        <div className="plan-offer-card__actions">
          <button
            type="button"
            className="plan-offer-card__btn plan-offer-card__btn--decline"
            disabled={submitting}
            onClick={() => decide("decline")}
          >
            Not now
          </button>
          <button
            type="button"
            className="plan-offer-card__btn plan-offer-card__btn--accept"
            disabled={submitting}
            onClick={() => decide("accept")}
          >
            Generate plan
          </button>
        </div>
      ) : null}
    </MovingBorderCard>
  );
}