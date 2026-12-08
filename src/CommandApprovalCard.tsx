import { useCallback, useState } from "react";
import { MovingBorderCard } from "./components/MovingBorderCard";
import type { AssistantCommandApprovalPart } from "./chatStore";
import type { CommandApprovalDecision } from "./commandApproval";

type Props = {
  part: AssistantCommandApprovalPart;
  onDecide: (decision: CommandApprovalDecision) => void;
};

export function CommandApprovalCard({ part, onDecide }: Props) {
  const pending = part.status === "pending";
  const [submitting, setSubmitting] = useState(false);

  const decide = useCallback(
    (decision: CommandApprovalDecision) => {
      if (!pending || submitting) return;
      setSubmitting(true);
      onDecide(decision);
    },
    [onDecide, pending, submitting],
  );

  return (
    <MovingBorderCard
      active={pending}
      className="command-approval-card"
      innerClassName="command-approval-card__surface"
    >
      <p className="command-approval-card__cmd">{part.command}</p>
      {part.reason.trim() ? (
        <p className="command-approval-card__reason">{part.reason}</p>
      ) : null}
      {pending ? (
        <div className="command-approval-card__actions">
          <button
            type="button"
            className="command-approval-card__btn command-approval-card__btn--decline"
            disabled={submitting}
            onClick={() => decide("decline")}
          >
            Decline
          </button>
          <button
            type="button"
            className="command-approval-card__btn command-approval-card__btn--always"
            disabled={submitting}
            onClick={() => decide("allow_always")}
          >
            Allow Always
          </button>
          <button
            type="button"
            className="command-approval-card__btn command-approval-card__btn--accept"
            disabled={submitting}
            onClick={() => decide("accept")}
          >
            Accept
          </button>
        </div>
      ) : (
        <p className="command-approval-card__resolved">
          {part.status === "declined"
            ? "Declined"
            : part.status === "allow_always"
              ? "Allowed (always)"
              : "Accepted"}
        </p>
      )}
    </MovingBorderCard>
  );
}