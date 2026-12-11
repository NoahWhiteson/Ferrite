import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AssistantMessageToolbar } from "./AssistantMessageToolbar";
import { assistantMessageHasBody } from "./assistantMessageText";
import { EditSummaryCard } from "./EditSummaryCard";
import { resolveEditSummaryAnchor, type FileEditSummaryItem } from "./fileEditSummary";
import type { AssistantToolPart, ChatAssistantMessage } from "./chatStore";
import { latestFollowUpInThread } from "./followUpOffer";

const COMPOSER_LAYOUT_EASE = [0.22, 1, 0.36, 1] as const;
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AttachmentIcon,
  Cancel01Icon,
  ComputerTerminal01Icon,
  File01Icon,
  FloorPlanIcon,
  SentIcon,
} from "@hugeicons/core-free-icons";
import {
  canPickWorkspaceFolder,
  formatComposerWorkspaceLabel,
} from "./workspaceLocation";
import { AssistantMessage } from "./AssistantMessage";
import type { CommandApprovalDecision } from "./commandApproval";
import type { PlanOfferDecision } from "./planOffer";
import type { ChatMessage } from "./chatStore";
import type { PendingComposerAttachment } from "./chatAttachments";
import { filesFromClipboardEvent } from "./composerPasteFiles";
import { ModelSelect, type ModelId } from "./ModelSelect";
import { ModelIcon } from "./ModelIcon";
import { modelLabelForPicker } from "./codexModels";
import { getModel, MODEL_SOURCE_LABELS } from "./models";

type Props = {
  active: boolean;
  messages: ChatMessage[];
  streamingTextPartId: string | null;
  onAssistantTextPartComplete: (messageId: string, partId: string) => void;
  onArchiveTool: (messageId: string, partId: string) => void;
  onRemoveTool?: (messageId: string, partId: string) => void;
  onArchiveApproval?: (messageId: string, partId: string) => void;
  onCommandApproval?: (
    messageId: string,
    partId: string,
    decision: CommandApprovalDecision,
  ) => void;
  onPlanOffer?: (
    messageId: string,
    partId: string,
    decision: PlanOfferDecision,
  ) => void;
  onArchivePlanOffer?: (messageId: string, partId: string) => void;
  onReviewFileEdit?: (item: FileEditSummaryItem) => void;
  onOpenToolFile?: (tool: AssistantToolPart) => void;
  onOpenWorkspaceFile?: (path: string) => void;
  message: string;
  modelIds: ModelId[];
  modelTabs: ModelId[];
  activeModelTab?: ModelId;
  onModelTabChange: (id: ModelId) => void;
  onMessageChange: (value: string) => void;
  onModelChange: (ids: ModelId[]) => void;
  onSend: () => void;
  onStopInference?: () => void;
  inferenceRunning?: boolean;
  onSendUserMessage?: (text: string) => void;
  onRegenerateAssistant?: (assistantMessageId: string) => void;
  pendingAttachments?: PendingComposerAttachment[];
  onPickAttachments?: () => void;
  onPasteAttachmentFiles?: (files: File[]) => void;
  onRemovePendingAttachment?: (id: string) => void;
  workspacePath: string;
  workspaceParentCustomized?: boolean;
  onWorkspacePathPick: () => void;
  openTerminalCount?: number;
  onOpenTerminals?: () => void;
  hasPlan?: boolean;
  onOpenPlan?: () => void;
  chatTitle?: string;
};

export function ChatView({
  active,
  messages,
  streamingTextPartId,
  onAssistantTextPartComplete,
  onArchiveTool,
  onRemoveTool,
  onArchiveApproval,
  onCommandApproval,
  onPlanOffer,
  onArchivePlanOffer,
  onReviewFileEdit,
  onOpenToolFile,
  onOpenWorkspaceFile,
  message,
  modelIds,
  modelTabs,
  activeModelTab,
  onModelTabChange,
  onMessageChange,
  onModelChange,
  onSend,
  onStopInference,
  inferenceRunning = false,
  onSendUserMessage,
  onRegenerateAssistant,
  pendingAttachments = [],
  onPickAttachments,
  onPasteAttachmentFiles,
  onRemovePendingAttachment,
  workspacePath,
  workspaceParentCustomized = false,
  onWorkspacePathPick,
  openTerminalCount = 0,
  onOpenTerminals,
  hasPlan = false,
  onOpenPlan,
  chatTitle = "Chat",
}: Props) {
  const latestFollowUp = useMemo(
    () => latestFollowUpInThread(messages, streamingTextPartId),
    [messages, streamingTextPartId],
  );

  const editSummaryAnchor = useMemo(
    () =>
      active
        ? resolveEditSummaryAnchor(messages, inferenceRunning)
        : null,
    [active, messages, inferenceRunning],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const modelTabGroupId = useId();
  const contentTrackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinnedToBottomRef = useRef(true);
  const prevMessageCountRef = useRef(0);
  const [scrollChromeVisible, setScrollChromeVisible] = useState(false);
  const workspaceLabel = formatComposerWorkspaceLabel(workspacePath, {
    hasCustomParent: workspaceParentCustomized,
  });

  const scrollPinThreshold = 96;
  const scrollRafRef = useRef(0);

  const isNearBottom = (el: HTMLDivElement) =>
    el.scrollHeight - el.scrollTop - el.clientHeight <= scrollPinThreshold;

  const scheduleScrollToBottom = () => {
    if (!pinnedToBottomRef.current) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = scrollRef.current;
      if (!el || !pinnedToBottomRef.current) return;
      el.scrollTop = el.scrollHeight;
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      pinnedToBottomRef.current = isNearBottom(el);
      setScrollChromeVisible(el.scrollTop > 14);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [active]);

  useEffect(() => {
    pinnedToBottomRef.current = true;
    scheduleScrollToBottom();
  }, [activeModelTab]);

  useEffect(() => {
    if (!active) return;
    const grew = messages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;

    if (grew) pinnedToBottomRef.current = true;
    scheduleScrollToBottom();
  }, [active, messages]);

  useEffect(() => {
    if (!active) return;
    const track = contentTrackRef.current;
    if (!track) return;

    scheduleScrollToBottom();
    const ro = new ResizeObserver(() => scheduleScrollToBottom());
    ro.observe(track);
    return () => {
      ro.disconnect();
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, [active, messages, streamingTextPartId]);

  useEffect(() => {
    if (!active) return;
    inputRef.current?.focus();
  }, [active]);

  useEffect(() => {
    if (active) return;
    setScrollChromeVisible(false);
  }, [active]);

  return (
    <LayoutGroup id="chat-view">
    <div className="chat-view-shell">
      {hasPlan || openTerminalCount > 0 ? (
        <div className="chat-chrome-chips">
          {hasPlan ? (
            <button
              type="button"
              className="chat-chrome-chip"
              aria-label="Open plan"
              onClick={() => onOpenPlan?.()}
            >
              <HugeiconsIcon icon={FloorPlanIcon} size={16} strokeWidth={2} />
            </button>
          ) : null}
          {openTerminalCount > 0 ? (
            <button
              type="button"
              className="chat-chrome-chip"
              aria-label={`Open ${openTerminalCount} terminal${openTerminalCount === 1 ? "" : "s"}`}
              onClick={() => onOpenTerminals?.()}
            >
              <HugeiconsIcon
                icon={ComputerTerminal01Icon}
                size={16}
                strokeWidth={2}
              />
              <span className="chat-chrome-chip__count">{openTerminalCount}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    <motion.div
      layoutRoot
      className={`chat-layout${active ? " chat-layout--active" : " chat-layout--idle"}`}
    >
      <h1 className="headline chat-headline">What do you want to build today?</h1>

      {activeModelTab && (
        <div className="terminal-tabs chat-model-tabs" role="tablist" aria-label="Chat models">
          {modelTabs.map((id, index) => {
            const model = getModel(id);
            const label = modelLabelForPicker(id);
            const selected = id === activeModelTab;
            return (
              <button
                key={id}
                id={`${modelTabGroupId}-tab-${index}`}
                type="button"
                className={`terminal-tab${selected ? " terminal-tab--active" : ""}`}
                role="tab"
                aria-selected={selected}
                aria-controls={`${modelTabGroupId}-panel`}
                tabIndex={selected ? 0 : -1}
                title={`${label} via ${MODEL_SOURCE_LABELS[model.provider]}`}
                onClick={() => onModelTabChange(id)}
                onKeyDown={(event) => {
                  const count = modelTabs.length;
                  const next = event.key === "ArrowRight" ? (index + 1) % count
                    : event.key === "ArrowLeft" ? (index + count - 1) % count
                    : event.key === "Home" ? 0
                    : event.key === "End" ? count - 1 : null;
                  if (next === null) return;
                  event.preventDefault();
                  onModelTabChange(modelTabs[next]);
                  document.getElementById(`${modelTabGroupId}-tab-${next}`)?.focus();
                }}
              >
                <ModelIcon provider={model.provider} brand={model.brand} />
                <span className="terminal-tab__title">{label}</span>
              </button>
            );
          })}
        </div>
      )}
      <div
        className="chat-conversation"
        id={activeModelTab ? `${modelTabGroupId}-panel` : undefined}
        role={activeModelTab ? "tabpanel" : undefined}
        aria-labelledby={activeModelTab ? `${modelTabGroupId}-tab-${modelTabs.indexOf(activeModelTab)}` : undefined}
      >
        <div
          className={`chat-scroll-chrome${scrollChromeVisible && active ? " chat-scroll-chrome--visible" : ""}`}
          aria-hidden={!scrollChromeVisible || !active}
        >
          <p className="chat-scroll-chrome__title">{chatTitle}</p>
        </div>

      <div
        ref={scrollRef}
        className="chat-messages"
        aria-live="polite"
        aria-label="Conversation"
      >
        <div ref={contentTrackRef} className="chat-messages__track">
        {messages.map((msg, index) => (
          <article
            key={msg.id}
            className={`chat-msg chat-msg--${msg.role}`}
          >
            {msg.role === "assistant" ? (
              <div className="chat-msg__assistant-wrap">
                {inferenceRunning && index === messages.length - 1 && msg.modelId && !msg.parts.length && (
                  <p className="chat-model-status" role="status">Working…</p>
                )}
                <AssistantMessage
                  message={msg}
                  streamingTextPartId={streamingTextPartId}
                  onTextPartComplete={(partId) =>
                    onAssistantTextPartComplete(msg.id, partId)
                  }
                  onArchiveTool={onArchiveTool}
                  onRemoveTool={onRemoveTool}
                  onArchiveApproval={onArchiveApproval}
                  onCommandApproval={onCommandApproval}
                  onPlanOffer={onPlanOffer}
                  onArchivePlanOffer={onArchivePlanOffer}
                  onOpenToolFile={onOpenToolFile}
                  onAcceptFollowUp={onSendUserMessage}
                  activeFollowUpPartId={latestFollowUp?.partId ?? null}
                />
                {(() => {
                  const assistant = msg as ChatAssistantMessage;
                  const streamingThis =
                    assistant.parts.some(
                      (p) =>
                        p.type === "text" && p.id === streamingTextPartId,
                    ) ?? false;
                  const showToolbar =
                    assistantMessageHasBody(assistant) && !streamingThis;
                  return showToolbar ? (
                    <AssistantMessageToolbar
                      message={assistant}
                      canRegenerate={
                        !inferenceRunning && !assistant.delegated &&
                        assistant.parts.some((p) => p.type === "text")
                      }
                      onRegenerate={() => onRegenerateAssistant?.(msg.id)}
                    />
                  ) : null;
                })()}
                <AnimatePresence initial={false}>
                  {editSummaryAnchor?.assistantMessageId === msg.id ? (
                    <EditSummaryCard
                      key={`edit-summary-${msg.id}`}
                      items={editSummaryAnchor.items}
                      onReviewFile={onReviewFileEdit}
                    />
                  ) : null}
                </AnimatePresence>
              </div>
            ) : (
              <div className="chat-msg__body">
                {msg.attachments?.length ? (
                  <ul className="chat-msg-attachments" aria-label="Attachments">
                    {msg.attachments.map((a) => (
                      <li
                        key={a.id}
                        className={`chat-msg-attachments__chip chat-msg-attachments__chip--${a.kind}`}
                        title={a.relativePath}
                      >
                        {onOpenWorkspaceFile ? (
                          <button
                            type="button"
                            className="chat-msg-attachments__preview"
                            title={`Preview ${a.name}`}
                            onClick={() => onOpenWorkspaceFile(a.relativePath)}
                          >
                            {a.name}
                          </button>
                        ) : a.name}
                        {a.kind === "reference" ? (
                          <span className="chat-msg-attachments__tag">ref</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {msg.content && msg.content !== "(see attachments)"
                  ? msg.content
                  : null}
              </div>
            )}
          </article>
        ))}
        </div>
      </div>

      <div
        className={`chat-composer-dock${active ? " chat-composer-dock--float" : ""}`}
      >
        <div className="composer-stack">
          <div className="composer-back" aria-hidden />
          <button
            type="button"
            className={`composer-context${canPickWorkspaceFolder() ? "" : " composer-context--static"}`}
            title={
              canPickWorkspaceFolder()
                ? workspacePath.trim()
                  ? `${workspacePath} — click to choose parent folder`
                  : "Click to choose parent folder"
                : workspacePath
            }
            disabled={!canPickWorkspaceFolder()}
            onClick={(e) => {
              e.stopPropagation();
              onWorkspacePathPick();
            }}
          >
            <HugeiconsIcon icon={File01Icon} size={13} strokeWidth={2} />
            <span
              className={`composer-context__path${workspaceLabel.isHint ? " composer-context__path--hint" : ""}`}
            >
              {workspaceLabel.text}
            </span>
          </button>
          <div className="composer">
          {pendingAttachments.length > 0 ? (
            <ul className="composer-attachments" aria-label="Pending attachments">
              {pendingAttachments.map((a) => (
                <li key={a.id} className="composer-attachments__chip">
                  <span
                    className="composer-attachments__name"
                    title={a.sourcePath ?? a.relativePath ?? a.name}
                  >
                    {a.name}
                  </span>
                  {a.kind === "reference" ? (
                    <span className="composer-attachments__tag">ref</span>
                  ) : null}
                  <button
                    type="button"
                    className="composer-attachments__remove"
                    aria-label={`Remove ${a.name}`}
                    onClick={() => onRemovePendingAttachment?.(a.id)}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <textarea
            ref={inputRef}
            className="composer-input"
            placeholder="Ask Ferrite…"
            rows={1}
            value={message}
            onChange={(e) => onMessageChange(e.target.value)}
            onPaste={(e) => {
              if (!canPickWorkspaceFolder()) return;
              const files = filesFromClipboardEvent(e.clipboardData);
              if (files.length === 0) return;
              e.preventDefault();
              onPasteAttachmentFiles?.(files);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (inferenceRunning) onStopInference?.();
                else onSend();
              }
            }}
          />
          <div className="composer-toolbar">
            <ModelSelect modelIds={modelIds} onModelChange={onModelChange} />
            <button
              type="button"
              className="icon-btn"
              aria-label="Attach file"
              disabled={!canPickWorkspaceFolder()}
              title={
                canPickWorkspaceFolder()
                  ? "Attach files (images & PDFs for analysis; video/audio as reference paths)"
                  : "Attachments require the Ferrite desktop app"
              }
              onClick={() => onPickAttachments?.()}
            >
              <HugeiconsIcon icon={AttachmentIcon} size={18} strokeWidth={2} />
            </button>
            <div className="toolbar-spacer" />
            <motion.button
              type="button"
              className={`send-btn${inferenceRunning ? " send-btn--stop" : ""}`}
              aria-label={inferenceRunning ? "Stop" : "Send"}
              title={inferenceRunning ? "Stop generation" : "Send"}
              onClick={inferenceRunning ? () => onStopInference?.() : onSend}
              whileTap={{ scale: 0.94 }}
              transition={{ type: "spring", stiffness: 520, damping: 32 }}
            >
              <span className="send-btn__icon">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={inferenceRunning ? "stop" : "send"}
                    className="send-btn__icon-layer"
                    initial={{ opacity: 0, scale: 0.72, rotate: -28 }}
                    animate={{ opacity: 1, scale: 1, rotate: 0 }}
                    exit={{ opacity: 0, scale: 0.72, rotate: 28 }}
                    transition={{ duration: 0.22, ease: COMPOSER_LAYOUT_EASE }}
                  >
                    <HugeiconsIcon
                      icon={inferenceRunning ? Cancel01Icon : SentIcon}
                      size={18}
                      strokeWidth={2}
                    />
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.button>
          </div>
        </div>
        </div>
      </div>
      </div>
    </motion.div>
    </div>
    </LayoutGroup>
  );
}
