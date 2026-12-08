import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowTurnBackwardIcon,
  FileEditIcon,
  Folder01Icon,
  GitCommitIcon,
  TextIcon,
} from "@hugeicons/core-free-icons";
import { invoke } from "@tauri-apps/api/core";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileEditSummaryItem } from "./fileEditSummary";
import {
  EDIT_SUMMARY_PREVIEW_COUNT,
  sortFileEditsBySize,
  sumFileEditLines,
} from "./fileEditSummary";
import { ToolLineDiff } from "./ToolLineDiff";
import { isTauriApp } from "./projectPaths";

type Props = {
  items: FileEditSummaryItem[];
  workspacePath: string;
};

function fileRowIcon(path: string) {
  if (/\.md$/i.test(path)) return TextIcon;
  return FileEditIcon;
}

async function resolveAbsolutePath(
  workspacePath: string,
  relativePath: string,
): Promise<string | null> {
  const rel = relativePath.trim().replace(/^\/+/, "");
  if (!rel) return null;
  if (!isTauriApp()) return null;
  try {
    const root = (await invoke<string>("workspace_root_path", {})).replace(
      /\/+$/,
      "",
    );
    return `${root}/${rel}`;
  } catch {
    const base = workspacePath.trim().replace(/\/+$/, "");
    if (!base) return null;
    return `${base}/${rel}`;
  }
}

async function revealInFolder(workspacePath: string, relativePath: string) {
  if (!isTauriApp()) return;
  const abs = await resolveAbsolutePath(workspacePath, relativePath);
  if (!abs) return;
  const escaped = abs.replace(/"/g, '\\"');
  await invoke<string>("workspace_run_command", {
    command: `open -R "${escaped}"`,
  });
}

async function openFile(workspacePath: string, relativePath: string) {
  if (!isTauriApp()) return;
  const abs = await resolveAbsolutePath(workspacePath, relativePath);
  if (!abs) return;
  const { openUrl } = await import("@tauri-apps/plugin-opener");
  await openUrl(`file://${abs}`);
}

const LIST_EXPAND_EASE = [0.25, 1, 0.5, 1] as const;

async function undoFileChanges(paths: string[]) {
  if (!isTauriApp() || paths.length === 0) return;
  const quoted = paths
    .map((p) => `"${p.trim().replace(/^\/+/, "").replace(/"/g, '\\"')}"`)
    .join(" ");
  await invoke<string>("workspace_run_command", {
    command: `git checkout -- ${quoted}`,
  });
}

export function EditSummaryCard({ items, workspacePath }: Props) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const [commitBusy, setCommitBusy] = useState(false);
  const [listExpanded, setListExpanded] = useState(false);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());

  const sortedItems = useMemo(() => sortFileEditsBySize(items), [items]);
  const previewItems = sortedItems.slice(0, EDIT_SUMMARY_PREVIEW_COUNT);
  const extraItems = sortedItems.slice(EDIT_SUMMARY_PREVIEW_COUNT);
  const hiddenCount = extraItems.length;

  const itemsKey = useMemo(
    () => items.map((i) => `${i.path}:${i.linesAdded}:${i.linesRemoved}`).join("|"),
    [items],
  );

  useEffect(() => {
    setListExpanded(false);
    setExpandedPaths(new Set());
  }, [itemsKey]);

  const totals = useMemo(() => sumFileEditLines(items), [items]);
  const label =
    items.length === 1 ? "Edited 1 file" : `Edited ${items.length} files`;

  const toggleRow = (path: string) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const onUndo = useCallback(async () => {
    if (undoBusy) return;
    setUndoBusy(true);
    try {
      await undoFileChanges(items.map((i) => i.path));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      window.alert(`Could not undo: ${msg}`);
    } finally {
      setUndoBusy(false);
    }
  }, [items, undoBusy]);

  const onReviewPrimary = useCallback(() => {
    void openFile(workspacePath, sortedItems[0]?.path ?? "");
  }, [sortedItems, workspacePath]);

  const renderFileRow = (item: FileEditSummaryItem, index?: number) => {
    const expanded = expandedPaths.has(item.path);
    return (
      <motion.li
        key={item.path}
        className="edit-summary__file"
        initial={
          index !== undefined ? { opacity: 0, x: -4 } : false
        }
        animate={{ opacity: 1, x: 0 }}
        transition={
          index !== undefined
            ? {
                delay: Math.min(index * 0.025, 0.2),
                duration: 0.28,
                ease: "easeOut",
              }
            : undefined
        }
      >
        <HugeiconsIcon
          icon={fileRowIcon(item.path)}
          size={16}
          strokeWidth={2}
          className="edit-summary__file-icon"
        />
        <span
          className={`edit-summary__path${expanded ? " edit-summary__path--expanded" : ""}`}
          title={item.path}
        >
          {item.path}
        </span>
        <ToolLineDiff
          linesAdded={item.linesAdded}
          linesRemoved={item.linesRemoved}
          className="edit-summary__diff"
        />
        <button
          type="button"
          className="edit-summary__icon-btn"
          aria-label={`Reveal ${item.path} in folder`}
          disabled={!isTauriApp()}
          onClick={() => void revealInFolder(workspacePath, item.path)}
        >
          <HugeiconsIcon icon={Folder01Icon} size={16} strokeWidth={2} />
        </button>
        <button
          type="button"
          className={`edit-summary__icon-btn edit-summary__chevron${expanded ? " edit-summary__chevron--open" : ""}`}
          aria-expanded={expanded}
          aria-label={`Toggle ${item.path}`}
          onClick={() => toggleRow(item.path)}
        >
          <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
        </button>
      </motion.li>
    );
  };

  const onCommit = useCallback(async () => {
    if (commitBusy || !isTauriApp()) return;
    const top = sortedItems
      .slice(0, 3)
      .map((i) => i.path.split("/").pop() ?? i.path)
      .join(", ");
    const fallback =
      items.length === 1
        ? `Update ${sortedItems[0]?.path ?? "file"}`
        : `Update ${items.length} files${top ? `: ${top}` : ""}`;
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
  }, [commitBusy, items.length, sortedItems]);

  return (
    <motion.div
      className="edit-summary"
      layout
      initial={{ opacity: 0, y: 10, height: 0, marginTop: 0 }}
      animate={{ opacity: 1, y: 0, height: "auto", marginTop: 12 }}
      exit={{ opacity: 0, y: -6, height: 0, marginTop: 0 }}
      transition={{
        layout: { duration: 0.48, ease: LIST_EXPAND_EASE },
        duration: 0.32,
        ease: [0.22, 1, 0.36, 1],
      }}
      style={{ overflow: "hidden" }}
    >
      <div className="edit-summary__head">
        <div className="edit-summary__head-main">
          <span className="edit-summary__head-icon" aria-hidden>
            <HugeiconsIcon icon={FileEditIcon} size={16} strokeWidth={2} />
          </span>
          <div className="edit-summary__head-text">
            <p className="edit-summary__title">{label}</p>
            <p className="edit-summary__totals">
              {totals.added > 0 ? (
                <span className="edit-summary__add">+{totals.added}</span>
              ) : (
                <span className="edit-summary__add edit-summary__add--zero">
                  +0
                </span>
              )}
              <span className="edit-summary__totals-gap" />
              {totals.removed > 0 ? (
                <span className="edit-summary__rm">-{totals.removed}</span>
              ) : (
                <span className="edit-summary__rm edit-summary__rm--zero">
                  -0
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="edit-summary__actions">
          <button
            type="button"
            className="edit-summary__btn edit-summary__btn--ghost"
            disabled={undoBusy || !isTauriApp()}
            onClick={() => void onUndo()}
          >
            <HugeiconsIcon icon={ArrowTurnBackwardIcon} size={16} strokeWidth={2} />
            Undo
          </button>
          <button
            type="button"
            className="edit-summary__btn edit-summary__btn--ghost"
            disabled={commitBusy || !isTauriApp()}
            onClick={() => void onCommit()}
          >
            <HugeiconsIcon icon={GitCommitIcon} size={16} strokeWidth={2} />
            Commit
          </button>
          <div className="edit-summary__review-wrap">
            <button
              type="button"
              className="edit-summary__btn edit-summary__btn--primary"
              onClick={() => void onReviewPrimary()}
              disabled={!isTauriApp()}
            >
              Review
            </button>
            <button
              type="button"
              className="edit-summary__btn edit-summary__btn--primary edit-summary__btn--chevron"
              aria-expanded={reviewOpen}
              aria-label="Review options"
              onClick={() => setReviewOpen((v) => !v)}
            >
              <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
            </button>
            {reviewOpen ? (
              <ul className="edit-summary__review-menu" role="menu">
                {sortedItems.map((item) => (
                  <li key={item.path} role="none">
                    <button
                      type="button"
                      role="menuitem"
                      className="edit-summary__review-item"
                      onClick={() => {
                        setReviewOpen(false);
                        void openFile(workspacePath, item.path);
                      }}
                    >
                      {item.path}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </div>

      <ul className="edit-summary__files">
        {previewItems.map((item) => renderFileRow(item))}
      </ul>

      <AnimatePresence initial={false}>
        {listExpanded && hiddenCount > 0 ? (
          <motion.div
            key="edit-summary-extra"
            className="edit-summary__extra"
            layout
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              height: { duration: 0.42, ease: LIST_EXPAND_EASE },
              opacity: { duration: 0.28, ease: "easeOut" },
              layout: { duration: 0.48, ease: LIST_EXPAND_EASE },
            }}
            style={{ overflow: "hidden" }}
          >
            <ul className="edit-summary__files edit-summary__files--extra">
              {extraItems.map((item, index) => renderFileRow(item, index))}
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {hiddenCount > 0 ? (
        <button
          type="button"
          className={`edit-summary__more${listExpanded ? " edit-summary__more--open" : ""}`}
          aria-expanded={listExpanded}
          onClick={() => setListExpanded((v) => !v)}
        >
          <span>
            {listExpanded
              ? "Show less"
              : `${hiddenCount} more file${hiddenCount === 1 ? "" : "s"}`}
          </span>
          <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
        </button>
      ) : null}
    </motion.div>
  );
}