import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearDebugLog,
  formatDebugLogForCopy,
  getDebugEntries,
  subscribeDebugLog,
  type DebugEntry,
  type DebugLevel,
} from "./debugLog";

type Props = {
  open: boolean;
  onClose: () => void;
};

const LEVEL_ORDER: Record<DebugLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function formatTime(ts: number): string {
  const d = new Date(ts);
  const base = d.toLocaleTimeString(undefined, {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${base}.${ms}`;
}

export function DebugLogPanel({ open, onClose }: Props) {
  const [rows, setRows] = useState<readonly DebugEntry[]>(getDebugEntries);
  const [levelMin, setLevelMin] = useState<DebugLevel>("debug");
  const [filter, setFilter] = useState("");
  const [copyHint, setCopyHint] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);

  useEffect(() => {
    if (!open) return;
    return subscribeDebugLog(() => setRows(getDebugEntries()));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !stickBottom.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, rows]);

  const filtered = rows.filter((e) => {
    if (LEVEL_ORDER[e.level] < LEVEL_ORDER[levelMin]) return false;
    if (!filter.trim()) return true;
    const q = filter.toLowerCase();
    return (
      e.category.toLowerCase().includes(q) ||
      e.message.toLowerCase().includes(q) ||
      (e.detail?.toLowerCase().includes(q) ?? false)
    );
  });

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    stickBottom.current = nearBottom;
  };

  const copyAll = useCallback(async () => {
    const text = formatDebugLogForCopy();
    try {
      await navigator.clipboard.writeText(text);
      setCopyHint("Copied");
    } catch {
      setCopyHint("Copy failed — select logs below");
    }
    window.setTimeout(() => setCopyHint(null), 2000);
  }, []);

  if (!open) return null;

  return (
    <div
      className="debug-log-overlay"
      role="dialog"
      aria-label="Debug log"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="debug-log-panel" onMouseDown={(e) => e.stopPropagation()}>
        <header className="debug-log-panel__header">
          <div>
            <h2 className="debug-log-panel__title">Debug log</h2>
            <p className="debug-log-panel__hint">Control+F — toggle · Esc — close</p>
          </div>
          <div className="debug-log-panel__actions">
            <label className="debug-log-panel__filter">
              <span>Filter</span>
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="category, message…"
                spellCheck={false}
              />
            </label>
            <label className="debug-log-panel__filter">
              <span>Level</span>
              <select
                value={levelMin}
                onChange={(e) => setLevelMin(e.target.value as DebugLevel)}
              >
                <option value="debug">debug+</option>
                <option value="info">info+</option>
                <option value="warn">warn+</option>
                <option value="error">error</option>
              </select>
            </label>
            <button type="button" className="debug-log-panel__btn" onClick={copyAll}>
              {copyHint ?? "Copy all"}
            </button>
            <button
              type="button"
              className="debug-log-panel__btn"
              onClick={() => {
                clearDebugLog();
                setRows([]);
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className="debug-log-panel__btn debug-log-panel__btn--primary"
              onClick={onClose}
            >
              Close
            </button>
          </div>
        </header>
        <div
          ref={scrollRef}
          className="debug-log-panel__body"
          onScroll={onScroll}
        >
          {filtered.length === 0 ? (
            <p className="debug-log-panel__empty">No log lines yet.</p>
          ) : (
            <ul className="debug-log-list">
              {filtered.map((e) => (
                <li
                  key={e.id}
                  className={`debug-log-line debug-log-line--${e.level}`}
                >
                  <div className="debug-log-line__head">
                    <span className="debug-log-line__time">{formatTime(e.ts)}</span>
                    <span className="debug-log-line__level">{e.level}</span>
                    <span className="debug-log-line__cat">{e.category}</span>
                    <span className="debug-log-line__msg">{e.message}</span>
                  </div>
                  {e.detail ? (
                    <pre className="debug-log-line__detail">{e.detail}</pre>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}