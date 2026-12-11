import { HugeiconsIcon } from "@hugeicons/react";
import {
  Copy01Icon,
  GitCommitIcon,
  RepeatIcon,
  Tick01Icon,
} from "@hugeicons/core-free-icons";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useState } from "react";
import { assistantMessagePlainText } from "./assistantMessageText";
import type { ChatAssistantMessage } from "./chatStore";
import { JevLogo } from "./JevLogo";
import { isTauriApp } from "./projectPaths";

type Props = {
  message: ChatAssistantMessage;
  canRegenerate: boolean;
  onRegenerate?: () => void;
};

export function AssistantMessageToolbar({
  message,
  canRegenerate,
  onRegenerate,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);

  const onCopy = useCallback(async () => {
    const text = assistantMessagePlainText(message);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }, [message]);

  const onCommit = useCallback(async () => {
    if (commitBusy || !isTauriApp()) return;
    const fallback =
      assistantMessagePlainText(message).split("\n")[0]?.trim().slice(0, 72) ||
      "Update from Ferrite";
    const commitMessage = window.prompt("Commit message", fallback);
    if (!commitMessage?.trim()) return;
    setCommitBusy(true);
    try {
      await invoke<string>("workspace_git_commit", {
        message: commitMessage.trim(),
        addAll: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      window.alert(msg);
    } finally {
      setCommitBusy(false);
    }
  }, [commitBusy, message]);

  const hasText = assistantMessagePlainText(message).length > 0;
  const jevUsed =
    message.jevUsed === true ||
    message.parts.some((p) => p.type === "tool" && p.kind === "jev");

  return (
    <div className="assistant-msg-toolbar" role="toolbar" aria-label="Message actions">
      {jevUsed ? (
        <span
          className="assistant-msg-toolbar__jev"
          data-tip="Jev was used"
          aria-label="Jev was used"
        >
          <JevLogo size={15} />
        </span>
      ) : null}
      <button
        type="button"
        className="assistant-msg-toolbar__btn"
        aria-label={copied ? "Copied" : "Copy message"}
        disabled={!hasText}
        onClick={() => void onCopy()}
      >
        <HugeiconsIcon
          icon={copied ? Tick01Icon : Copy01Icon}
          size={16}
          strokeWidth={2}
        />
      </button>
      <button
        type="button"
        className="assistant-msg-toolbar__btn"
        aria-label="Commit workspace changes"
        disabled={!isTauriApp() || commitBusy}
        title={
          isTauriApp()
            ? "Git commit all workspace changes"
            : "Commit requires the Ferrite app"
        }
        onClick={() => void onCommit()}
      >
        <HugeiconsIcon icon={GitCommitIcon} size={16} strokeWidth={2} />
      </button>
      <button
        type="button"
        className="assistant-msg-toolbar__btn"
        aria-label="Regenerate response"
        disabled={!canRegenerate}
        title="Regenerate this reply"
        onClick={() => onRegenerate?.()}
      >
        <HugeiconsIcon icon={RepeatIcon} size={16} strokeWidth={2} />
      </button>
    </div>
  );
}