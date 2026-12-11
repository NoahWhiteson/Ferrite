import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { toolActionLabel } from "./agentToolActions";
import type { AssistantToolPart } from "./chatStore";
import { ToolActionCard } from "./ToolActionCard";
import { ToolActionRow } from "./ToolActionRow";
import { canPreviewTool } from "./fileViewer";

const PEEK_RUNNING = 2;
const COLLAPSE_GROUP_AT = 2;

type Props = {
  parts: AssistantToolPart[];
  onOpenFile?: (tool: AssistantToolPart) => void;
};

function summarizeGroup(tools: AssistantToolPart[]): string {
  if (tools.length === 1) {
    const t = tools[0];
    return toolActionLabel(t.kind, t.path);
  }
  const running = tools.filter((t) => t.status === "running").length;
  const n = tools.length;
  if (running > 0) return `${n} actions · ${running} running`;
  return `${n} actions completed`;
}

export function ToolActionGroup({ parts, onOpenFile }: Props) {
  const running = useMemo(
    () => parts.filter((p) => p.status === "running"),
    [parts],
  );
  const anyRunning = running.length > 0;
  const [expanded, setExpanded] = useState(false);

  if (parts.length < COLLAPSE_GROUP_AT) {
    const only = parts[0];
    return (
      <ToolActionCard
        kind={only.kind}
        path={only.path}
        status={only.status}
        linesAdded={only.linesAdded}
        linesRemoved={only.linesRemoved}
        onOpen={onOpenFile && canPreviewTool(only) ? () => onOpenFile(only) : undefined}
      />
    );
  }

  const summary = summarizeGroup(parts);
  const peek = !expanded ? running.slice(0, PEEK_RUNNING) : [];

  return (
    <motion.div
      className={`tool-action-group${expanded ? " tool-action-group--expanded" : ""}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      <button
        type="button"
        className="tool-action-group__toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="tool-action-group__summary">
          {anyRunning && !expanded ? (
            <span className="tool-action-group__summary-spin" aria-hidden />
          ) : null}
          <span className="tool-action-group__summary-text">{summary}</span>
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={16}
          strokeWidth={2}
          className="tool-action-group__chevron"
        />
      </button>

      {peek.length > 0 ? (
        <ul className="tool-action-group__peek" aria-label="Running actions">
          {peek.map((tool) => (
            <li key={tool.id}>
              <ToolActionRow
                kind={tool.kind}
                path={tool.path}
                status={tool.status}
                compact
                linesAdded={tool.linesAdded}
                linesRemoved={tool.linesRemoved}
              />
            </li>
          ))}
          {running.length > peek.length ? (
            <li className="tool-action-group__peek-more">
              +{running.length - peek.length} more running
            </li>
          ) : null}
        </ul>
      ) : null}

      {expanded ? (
        <ul className="tool-action-group__list" aria-label="All actions">
          {parts.map((tool) => (
            <li key={tool.id}>
              <ToolActionRow
                kind={tool.kind}
                path={tool.path}
                status={tool.status}
                compact
                linesAdded={tool.linesAdded}
                linesRemoved={tool.linesRemoved}
                onOpen={onOpenFile && canPreviewTool(tool) ? () => onOpenFile(tool) : undefined}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </motion.div>
  );
}
