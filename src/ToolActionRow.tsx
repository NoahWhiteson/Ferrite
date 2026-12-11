import { HugeiconsIcon } from "@hugeicons/react";
import { toolActionIcon, toolActionLabel } from "./agentToolActions";
import type { ToolActionKind, ToolActionStatus } from "./chatStore";
import { ToolLineDiff, showsLineDiff } from "./ToolLineDiff";

type Props = {
  kind: ToolActionKind;
  path: string;
  status: ToolActionStatus;
  compact?: boolean;
  linesAdded?: number;
  linesRemoved?: number;
  onOpen?: () => void;
};

export function ToolActionRow({
  kind,
  path,
  status,
  compact,
  linesAdded,
  linesRemoved,
  onOpen,
}: Props) {
  const busy = status === "running";
  const label = toolActionLabel(kind, path);

  const className = `tool-action-row${compact ? " tool-action-row--compact" : ""}`;
  const content = (
    <>
      <span className="tool-action-row__lead">
        <HugeiconsIcon
          icon={toolActionIcon(kind)}
          size={compact ? 16 : 18}
          strokeWidth={2}
          className="tool-action-row__icon"
        />
        <span className="tool-action-row__label">{label}</span>
        {!busy && showsLineDiff(kind, linesAdded, linesRemoved) ? (
          <ToolLineDiff linesAdded={linesAdded} linesRemoved={linesRemoved} />
        ) : null}
      </span>
      <span className="tool-action-row__status" aria-hidden>
        {busy ? (
          <span className="tool-action-row__spinner" />
        ) : (
          <svg className="tool-action-row__check" viewBox="0 0 20 20" fill="none">
            <path
              d="M5 10.5l3 3 7-7"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" className={`${className} tool-action-row--openable`} onClick={onOpen}>
      {content}
    </button>
  ) : (
    <div className={className} aria-busy={busy}>{content}</div>
  );
}
