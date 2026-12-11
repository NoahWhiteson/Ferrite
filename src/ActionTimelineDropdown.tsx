import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { toolActionIcon, toolActionLabel } from "./agentToolActions";
import type { AssistantToolPart } from "./chatStore";
import { ToolLineDiff, showsLineDiff } from "./ToolLineDiff";
import { canPreviewTool } from "./fileViewer";

type Props = {
  tools: AssistantToolPart[];
  onOpenFile?: (tool: AssistantToolPart) => void;
};

function sortTimeline(tools: AssistantToolPart[]): AssistantToolPart[] {
  return [...tools].sort(
    (a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0),
  );
}

function TimelineEntry({ tool, onOpen }: { tool: AssistantToolPart; onOpen?: () => void }) {
  const content = (
    <>
      <HugeiconsIcon icon={toolActionIcon(tool.kind)} size={15} strokeWidth={2} className="action-timeline__step-icon" />
      <span className="action-timeline__step-label">
        {toolActionLabel(tool.kind, tool.path)}
        {tool.status === "done" && showsLineDiff(tool.kind, tool.linesAdded, tool.linesRemoved) ? (
          <ToolLineDiff
            className="action-timeline__step-diff"
            linesAdded={tool.linesAdded}
            linesRemoved={tool.linesRemoved}
          />
        ) : null}
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" className="action-timeline__entry action-timeline__entry--openable" onClick={onOpen}>
      {content}
    </button>
  ) : <div className="action-timeline__entry">{content}</div>;
}

export function ActionTimelineDropdown({ tools, onOpenFile }: Props) {
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => sortTimeline(tools), [tools]);

  if (tools.length === 0) return null;

  return (
    <motion.div
      className={`action-timeline${open ? " action-timeline--open" : ""}`}
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{
        layout: { duration: 0.48, ease: [0.25, 1, 0.5, 1] },
        opacity: { duration: 0.35, ease: "easeOut" },
      }}
    >
      <button
        type="button"
        className="action-timeline__toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="action-timeline__label">
          <span className="action-timeline__shimmer">Actions</span>
          {tools.length > 1 ? (
            <span className="action-timeline__count">{tools.length}</span>
          ) : null}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={14}
          strokeWidth={2}
          className="action-timeline__chevron"
        />
      </button>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="panel"
            className="action-timeline__panel"
            layout
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              height: { duration: 0.42, ease: [0.25, 1, 0.5, 1] },
              opacity: { duration: 0.28, ease: "easeOut" },
              layout: { duration: 0.48, ease: [0.25, 1, 0.5, 1] },
            }}
          >
            <ol className="action-timeline__list">
              {sorted.map((tool, index) => (
                <motion.li
                  key={tool.id}
                  className="action-timeline__step"
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{
                    delay: Math.min(index * 0.025, 0.2),
                    duration: 0.28,
                    ease: "easeOut",
                  }}
                >
                  <TimelineEntry
                    tool={tool}
                    onOpen={onOpenFile && canPreviewTool(tool) ? () => onOpenFile(tool) : undefined}
                  />
                </motion.li>
              ))}
            </ol>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}
