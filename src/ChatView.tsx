import { LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useRef } from "react";
import { latestFollowUpInThread } from "./followUpOffer";

const COMPOSER_LAYOUT_EASE = [0.22, 1, 0.36, 1] as const;
const COMPOSER_LAYOUT_MS = 0.48;
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AttachmentIcon,
  Cancel01Icon,
  ComputerTerminal01Icon,
  File01Icon,
  SentIcon,
} from "@hugeicons/core-free-icons";
import { canPickWorkspaceFolder } from "./workspaceLocation";
import { AssistantMessage } from "./AssistantMessage";
import type { CommandApprovalDecision } from "./commandApproval";
import type { ChatMessage } from "./chatStore";
import type { PendingComposerAttachment } from "./chatAttachments";
import { filesFromClipboardEvent } from "./composerPasteFiles";
import { ModelSelect, type ModelId } from "./ModelSelect";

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
  message: string;
  modelId: ModelId;
  onMessageChange: (value: string) => void;
  onModelChange: (id: ModelId) => void;
  onSend: () => void;
  onSendUserMessage?: (text: string) => void;
  pendingAttachments?: PendingComposerAttachment[];
  onPickAttachments?: () => void;
  onPasteAttachmentFiles?: (files: File[]) => void;
  onRemovePendingAttachment?: (id: string) => void;
  workspacePath: string;
  onWorkspacePathPick: () => void;
  openTerminalCount?: number;
  onOpenTerminals?: () => void;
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
  message,
  modelId,
  onMessageChange,
  onModelChange,
  onSend,
  onSendUserMessage,
  pendingAttachments = [],
  onPickAttachments,
  onPasteAttachmentFiles,
  onRemovePendingAttachment,
  workspacePath,
  onWorkspacePathPick,
  openTerminalCount = 0,
  onOpenTerminals,
}: Props) {
  const latestFollowUp = useMemo(
    () => latestFollowUpInThread(messages, streamingTextPartId),
    [messages, streamingTextPartId],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentTrackRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinnedToBottomRef = useRef(true);
  const prevMessageCountRef = useRef(0);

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
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [active]);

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

  return (
    <LayoutGroup id="chat-view">
    <div
      className={`chat-layout${active ? " chat-layout--active" : " chat-layout--idle"}`}
    >
      {openTerminalCount > 0 ? (
        <button
          type="button"
          className="chat-terminal-chip"
          aria-label={`Open ${openTerminalCount} terminal${openTerminalCount === 1 ? "" : "s"}`}
          onClick={() => onOpenTerminals?.()}
        >
          <HugeiconsIcon
            icon={ComputerTerminal01Icon}
            size={16}
            strokeWidth={2}
          />
          <span className="chat-terminal-chip__count">{openTerminalCount}</span>
        </button>
      ) : null}
      <h1 className="headline chat-headline">What do you want to build today?</h1>

      <div
        ref={scrollRef}
        className="chat-messages"
        aria-live="polite"
        aria-label="Conversation"
      >
        <div ref={contentTrackRef} className="chat-messages__track">
        {messages.map((msg) => (
          <article
            key={msg.id}
            className={`chat-msg chat-msg--${msg.role}`}
          >
            {msg.role === "assistant" ? (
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
                onAcceptFollowUp={onSendUserMessage}
                activeFollowUpPartId={latestFollowUp?.partId ?? null}
              />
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
                        {a.name}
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

      <motion.div
        className="chat-composer-dock"
        layout="position"
        layoutDependency={active}
        transition={{
          layout: { duration: COMPOSER_LAYOUT_MS, ease: COMPOSER_LAYOUT_EASE },
        }}
      >
        <div className="composer-stack">
          <div className="composer-back" aria-hidden />
          {!active ? (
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
              <span className="composer-context__path composer-context__path--hint">
                Create a folder for me
              </span>
            </button>
          ) : null}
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
                onSend();
              }
            }}
          />
          <div className="composer-toolbar">
            <ModelSelect modelId={modelId} onModelChange={onModelChange} />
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
            <button
              type="button"
              className="send-btn"
              aria-label="Send"
              onClick={onSend}
            >
              <HugeiconsIcon icon={SentIcon} size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
        </div>
      </motion.div>
    </div>
    </LayoutGroup>
  );
}