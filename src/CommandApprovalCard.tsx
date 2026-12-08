import { useCallback, useState } from "react";
import { MovingBorderCard } from "./components/MovingBorderCard";
import type { AssistantCommandApprovalPart } from "./chatStore";
import { terminalAllowAlwaysEnabled } from "./approvalPolicy";
import type { CommandApprovalDecision } from "./commandApproval";

type Props = {
  part: AssistantCommandApprovalPart;
  onDecide: (decision: CommandApprovalDecision) => void;
};

const DESTRUCTIVE_HINT =
  "This action can cause irreversible damage. Review carefully before accepting.";

export function CommandApprovalCard({ part, onDecide }: Props) {
  const pending = part.status === "pending";
  const [submitting, setSubmitting] = useState(false);
  const destructive = part.destructive === true;
  const showAllowAlways =
    pending &&
    terminalAllowAlwaysEnabled() &&
    (part.approvalKind === "terminal" || !part.approvalKind);
  const cleanup = part.chatCleanup ?? [];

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
      destructive={destructive}
      className="command-approval-card"
      innerClassName="command-approval-card__surface"
    >
      {destructive ? (
        <span
          className="command-approval-card__destructive-hint"
          role="img"
          aria-label={DESTRUCTIVE_HINT}
          title={DESTRUCTIVE_HINT}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden
          >
            <path
              d="M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      ) : null}
      <p className="command-approval-card__cmd">{part.command}</p>
      {part.reason.trim() ? (
        <p className="command-approval-card__reason">{part.reason}</p>
      ) : null}
      {cleanup.length > 0 ? (
        <details className="command-approval-card__cleanup">
          <summary>
            {cleanup.length} chat{cleanup.length === 1 ? "" : "s"} to remove
          </summary>
          <ul className="command-approval-card__cleanup-list">
            {cleanup.map((item) => (
              <li key={item.chatId} title={item.chatId}>
                {item.title}
              </li>
            ))}
          </ul>
        </details>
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
          {showAllowAlways ? (
            <button
              type="button"
              className="command-approval-card__btn command-approval-card__btn--always"
              disabled={submitting}
              onClick={() => decide("allow_always")}
            >
              Allow Always
            </button>
          ) : null}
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