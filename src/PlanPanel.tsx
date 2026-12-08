import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef } from "react";
import { AssistantMarkdown } from "./AssistantMarkdown";
import type { AssistantPlanPart } from "./chatStore";

type Props = {
  open: boolean;
  plan: AssistantPlanPart | null;
  inferenceRunning?: boolean;
  onClose: () => void;
  onBuild: () => void;
};

export function PlanPanel({
  open,
  plan,
  inferenceRunning = false,
  onClose,
  onBuild,
}: Props) {
  if (!open || !plan) return null;

  const ready = plan.status === "ready";
  const writing = plan.status === "writing" || (inferenceRunning && !ready);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!writing || !bodyRef.current) return;
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [plan.markdown, writing]);

  return (
    <aside className="plan-dock" aria-label="Project plan">
      <div className="plan-dock__shell">
        <header className="plan-dock__head">
          <div className="plan-dock__title-row">
            <span className="plan-dock__emoji" aria-hidden>
              {plan.emoji}
            </span>
            <h2 className="plan-dock__title">{plan.title}</h2>
          </div>
          <button
            type="button"
            className="plan-dock__close"
            aria-label="Close plan panel"
            onClick={onClose}
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} />
          </button>
        </header>
        <div className="plan-dock__body" ref={bodyRef}>
          {plan.markdown.trim() ? (
            <AssistantMarkdown
              content={plan.markdown}
              className={`ade-markdown plan-dock__markdown${writing ? " plan-dock__markdown--live" : ""}`}
            />
          ) : (
            <p className="plan-dock__placeholder">
              {writing ? "Writing plan…" : "Plan is taking shape…"}
            </p>
          )}
          <div className="plan-dock__tail">
            {writing && !ready ? (
              <span className="plan-dock__status">Writing plan…</span>
            ) : null}
            {ready && !plan.built ? (
              <button
                type="button"
                className="plan-dock__build"
                onClick={onBuild}
              >
                Build It!
              </button>
            ) : null}
            {plan.built ? (
              <span className="plan-dock__status plan-dock__status--done">
                Build started
              </span>
            ) : null}
          </div>
        </div>
      </div>
    </aside>
  );
}