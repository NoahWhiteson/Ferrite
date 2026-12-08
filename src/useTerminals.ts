import { useCallback, useEffect, useState } from "react";
import { isTauriApp } from "./projectPaths";

export type TerminalInfo = {
  id: string;
  title: string;
  running: boolean;
};

export function useTerminals() {
  const [terminals, setTerminals] = useState<TerminalInfo[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isTauriApp()) {
      setTerminals([]);
      return;
    }
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const list = await invoke<TerminalInfo[]>("terminal_list", {});
      setTerminals(list);
      if (list.length === 0) {
        setPanelOpen(false);
        setActiveId(null);
        return;
      }
      setActiveId((prev) => {
        if (prev && list.some((t) => t.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      setTerminals([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    if (!isTauriApp()) return;

    let cancelled = false;
    const cleanups: (() => void)[] = [];

    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      if (cancelled) return;

      cleanups.push(
        await listen("terminal-spawned", () => {
          void refresh();
          setPanelOpen(true);
        }),
      );
      cleanups.push(
        await listen("terminal-exit", () => {
          void refresh();
        }),
      );
    })();

    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
    };
  }, [refresh]);

  const runningCount = terminals.length;

  const openPanel = useCallback(() => {
    setPanelOpen(true);
    void refresh();
  }, [refresh]);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
  }, []);

  const killTerminal = useCallback(
    async (id: string) => {
      if (!isTauriApp()) return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("terminal_kill", { id });
      await refresh();
    },
    [refresh],
  );

  return {
    terminals,
    runningCount,
    panelOpen,
    setPanelOpen,
    activeId,
    setActiveId,
    openPanel,
    closePanel,
    refresh,
    killTerminal,
  };
}