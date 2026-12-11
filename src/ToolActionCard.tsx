import { motion } from "motion/react";
import type { ToolActionKind, ToolActionStatus } from "./chatStore";
import { ToolActionRow } from "./ToolActionRow";

type Props = {
  kind: ToolActionKind;
  path: string;
  status: ToolActionStatus;
  linesAdded?: number;
  linesRemoved?: number;
  onOpen?: () => void;
};

export { toolActionLabel } from "./agentToolActions";

export function ToolActionCard({
  kind,
  path,
  status,
  linesAdded,
  linesRemoved,
  onOpen,
}: Props) {
  return (
    <motion.div
      className="tool-action-card"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      aria-busy={status === "running"}
    >
      <ToolActionRow
        kind={kind}
        path={path}
        status={status}
        linesAdded={linesAdded}
        linesRemoved={linesRemoved}
        onOpen={onOpen}
      />
    </motion.div>
  );
}
