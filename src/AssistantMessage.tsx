import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { ActionTimelineDropdown } from "./ActionTimelineDropdown";
import { AssistantStream } from "./AssistantStream";
import { segmentAssistantParts } from "./assistantPartSegments";
import type { AssistantToolPart, ChatAssistantMessage } from "./chatStore";
import { CommandApprovalCard } from "./CommandApprovalCard";
import { FollowUpOfferTab } from "./FollowUpOfferTab";
import { PlanOfferCard } from "./PlanOfferCard";
import { ToolActionGroup } from "./ToolActionGroup";
import type { CommandApprovalDecision } from "./commandApproval";
import { useScheduleApprovalArchival } from "./useScheduleApprovalArchival";
import { useSchedulePlanOfferArchival } from "./useSchedulePlanOfferArchival";
import type { PlanOfferDecision } from "./planOffer";
import { useScheduleToolArchival } from "./useScheduleToolArchival";

const LAYOUT_EASE = [0.25, 1, 0.5, 1] as const;
const LAYOUT_MS = 0.48;

const SEGMENT_EXIT = {
  opacity: 0,
  height: 0,
  marginTop: 0,
  marginBottom: 0,
};

type Props = {
  message: ChatAssistantMessage;
  streamingTextPartId: string | null;
  onTextPartComplete: (partId: string) => void;
  onArchiveTool: (messageId: string, partId: string) => void;
  onRemoveTool?: (messageId: string, partId: string) => void;
  onArchiveApproval?: (messageId: string, partId: string) => void;
  onCommandApproval?: (
    messageId: string,
    partId: string,
    decision: CommandApprovalDecision,
  ) => void;
  onAcceptFollowUp?: (userMessage: string) => void;
  activeFollowUpPartId?: string | null;
  onPlanOffer?: (
    messageId: string,
    partId: string,
    decision: PlanOfferDecision,
  ) => void;
  onArchivePlanOffer?: (messageId: string, partId: string) => void;
  onOpenToolFile?: (tool: AssistantToolPart) => void;
};

export function AssistantMessage({
  message,
  streamingTextPartId,
  onTextPartComplete,
  onArchiveTool,
  onRemoveTool,
  onArchiveApproval,
  onCommandApproval,
  onAcceptFollowUp,
  activeFollowUpPartId = null,
  onPlanOffer,
  onArchivePlanOffer,
  onOpenToolFile,
}: Props) {
  const parts = message.parts ?? [];
  const archivedTools = message.archivedTools ?? [];
  const segments = segmentAssistantParts(parts);

  useScheduleToolArchival(message.id, parts, onArchiveTool, onRemoveTool);
  useScheduleApprovalArchival(
    message.id,
    parts,
    onArchiveApproval ?? (() => undefined),
  );
  useSchedulePlanOfferArchival(
    message.id,
    parts,
    onArchivePlanOffer ?? (() => undefined),
  );

  return (
    <LayoutGroup id={message.id}>
      <motion.div
        className="chat-msg__stack"
        layout="position"
        transition={{ layout: { duration: LAYOUT_MS, ease: LAYOUT_EASE } }}
      >
        <AnimatePresence initial={false}>
          {archivedTools.length > 0 ? (
            <motion.div
              key="actions-timeline"
              layout="position"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{
                layout: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
                opacity: { duration: 0.35 },
                height: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
              }}
              style={{ overflow: "hidden", width: "100%" }}
            >
              <ActionTimelineDropdown tools={archivedTools} onOpenFile={onOpenToolFile} />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence initial={false} mode="popLayout">
          {segments.map((segment) => {
            if (segment.type === "follow_up_offer") {
              return (
                <motion.div
                  key={segment.part.id}
                  className="chat-msg__segment chat-msg__segment--follow-up"
                  layout="position"
                  transition={{
                    layout: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
                  }}
                  style={{ width: "100%" }}
                >
                  <div className="chat-msg__body">
                    <FollowUpOfferTab
                      offer={segment.part.question}
                      acceptMessage={segment.part.acceptMessage}
                      active={
                        !!onAcceptFollowUp &&
                        activeFollowUpPartId === segment.part.id
                      }
                      onSend={onAcceptFollowUp ?? (() => undefined)}
                    />
                  </div>
                </motion.div>
              );
            }

            if (segment.type === "approval") {
              return (
                <div
                  key={`approval-${segment.part.id}`}
                  className="chat-msg__segment chat-msg__segment--approval"
                >
                  <CommandApprovalCard
                    part={segment.part}
                    onDecide={(decision) =>
                      onCommandApproval?.(message.id, segment.part.id, decision)
                    }
                  />
                </div>
              );
            }

            if (segment.type === "plan_offer") {
              return (
                <div
                  key={`plan-offer-${segment.part.id}`}
                  className="chat-msg__segment chat-msg__segment--plan-offer"
                >
                  <PlanOfferCard
                    part={segment.part}
                    onDecide={(decision) =>
                      onPlanOffer?.(message.id, segment.part.id, decision)
                    }
                  />
                </div>
              );
            }

            if (segment.type === "tools") {
              const key = segment.parts.map((p) => p.id).join("-");
              return (
                <motion.div
                  key={`tools-${key}`}
                  className="chat-msg__segment"
                  layout="position"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={SEGMENT_EXIT}
                  transition={{
                    layout: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
                    height: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
                    opacity: { duration: 0.3, ease: "easeOut" },
                  }}
                  style={{ overflow: "hidden", width: "100%" }}
                >
                  <ToolActionGroup parts={segment.parts} onOpenFile={onOpenToolFile} />
                </motion.div>
              );
            }

            const part = segment.part;
            const play = part.id === streamingTextPartId;
            return (
              <motion.div
                key={part.id}
                className="chat-msg__segment"
                layout="position"
                transition={{
                  layout: { duration: LAYOUT_MS, ease: LAYOUT_EASE },
                }}
                style={{ width: "100%" }}
              >
                <AssistantStream
                  text={part.content}
                  live={play}
                  play={false}
                  onComplete={() => {
                    if (play) onTextPartComplete(part.id);
                  }}
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </motion.div>
    </LayoutGroup>
  );
}
