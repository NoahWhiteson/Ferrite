import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import type { TerminalInfo } from "./useTerminals";
import { isTauriApp } from "./projectPaths";

type Props = {
  open: boolean;
  terminals: TerminalInfo[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  onKill: (id: string) => void;
};

export function TerminalPanel({
  open,
  terminals,
  activeId,
  onSelect,
  onClose,
  onKill,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const syncPtySize = (term: Terminal) => {
    fitRef.current?.fit();
    const id = activeIdRef.current;
    if (!id || !isTauriApp()) return;
    void import("@tauri-apps/api/core").then(({ invoke }) =>
      invoke("terminal_resize", {
        id,
        cols: term.cols,
        rows: term.rows,
      }),
    );
  };

  useEffect(() => {
    if (!open || !hostRef.current) return;

    const term = new Terminal({
      fontFamily:
        'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 12,
      lineHeight: 1.35,
      theme: {
        background: "#0c0c0e",
        foreground: "#e8e8ec",
        cursor: "#e8e8ec",
      },
      cursorBlink: true,
      scrollback: 8000,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);
    syncPtySize(term);
    termRef.current = term;
    fitRef.current = fit;

    const ro =
      typeof ResizeObserver !== "undefined" && hostRef.current
        ? new ResizeObserver(() => {
            if (termRef.current) syncPtySize(termRef.current);
          })
        : null;
    ro?.observe(hostRef.current);

    const onResize = () => {
      if (termRef.current) syncPtySize(termRef.current);
    };
    window.addEventListener("resize", onResize);

    term.onData((data) => {
      const id = activeIdRef.current;
      if (!id || !isTauriApp()) return;
      void import("@tauri-apps/api/core").then(({ invoke }) =>
        invoke("terminal_write", { id, data }),
      );
    });

    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", onResize);
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !activeId || !termRef.current || !isTauriApp()) return;
    const term = termRef.current;

    let cancelled = false;
    void (async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      const tail = await invoke<string>("terminal_read_tail", {
        id: activeId,
        maxChars: 48_000,
      });
      if (cancelled) return;
      term.reset();
      if (tail) term.write(tail);
      syncPtySize(term);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, activeId]);

  useEffect(() => {
    if (!open || !isTauriApp()) return;

    let unlisten: (() => void) | undefined;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      unlisten = await listen<{ id: string; data: string }>(
        "terminal-output",
        (event) => {
          if (event.payload.id !== activeIdRef.current) return;
          termRef.current?.write(event.payload.data);
        },
      );
    })();

    return () => {
      unlisten?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <aside className="terminal-dock" aria-label="Terminals">
      <div className="terminal-dock__shell">
      <div className="terminal-dock__head">
        <div className="terminal-tabs" role="tablist">
          {terminals.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === activeId}
              className={`terminal-tab${t.id === activeId ? " terminal-tab--active" : ""}`}
              onClick={() => onSelect(t.id)}
            >
              <span className="terminal-tab__title">{t.title}</span>
              {!t.running ? (
                <span className="terminal-tab__badge">ended</span>
              ) : null}
              <span
                className="terminal-tab__close"
                role="button"
                tabIndex={-1}
                aria-label={`Close ${t.title}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onKill(t.id);
                }}
              >
                ×
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="terminal-dock__close"
          aria-label="Close terminal panel"
          onClick={onClose}
        >
          <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} />
        </button>
      </div>
      <div className="terminal-dock__body" ref={hostRef} />
      </div>
    </aside>
  );
}