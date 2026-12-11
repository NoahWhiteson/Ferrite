import { invoke } from "@tauri-apps/api/core";
import { isTauriApp } from "./projectPaths";

export type CursorCatalogModel = { id: string; name: string };
type Probe =
  | { status: "missing" | "signedOut" }
  | { status: "connected"; models: CursorCatalogModel[] };

type CursorConnection = {
  status: "disconnected" | "checking" | "signingIn" | "missing" | "signedOut" | "connected" | "error";
  models: readonly CursorCatalogModel[];
  error?: string;
};

const STORAGE_KEY = "ade-cursor-connection";
const listeners = new Set<() => void>();
let catalog = load();
let snapshot: CursorConnection = {
  status: catalog.enabled ? "checking" : "disconnected",
  models: catalog.models,
};
let pending: Promise<void> | null = null;
let revision = 0;

function load(): { enabled: boolean; models: CursorCatalogModel[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (stored && Array.isArray(stored.models)) {
      return { enabled: stored.enabled === true, models: stored.models.filter(
        (model: CursorCatalogModel) => typeof model?.id === "string" && typeof model?.name === "string",
      ) };
    }
  } catch {
    // Use an empty catalog if stored settings are unavailable.
  }
  return { enabled: false, models: [] };
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(catalog));
  } catch {
    // The in-memory connection remains available for this session.
  }
}

function update(next: CursorConnection) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribeCursorConnection(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getCursorConnection(): CursorConnection {
  return snapshot;
}

export function refreshCursorConnection(signIn = false): Promise<void> {
  if (pending) return pending;
  if (!isTauriApp()) return Promise.resolve();
  const request = ++revision;
  update({ status: signIn ? "signingIn" : "checking", models: catalog.models });
  pending = (async () => {
    try {
      if (signIn) await invoke("cursor_login");
      const connection = await invoke<Probe>("cursor_connection");
      if (request !== revision) return;
      if (connection.status === "connected") {
        catalog = { enabled: true, models: connection.models };
        save();
      }
      update({ status: connection.status, models: catalog.models });
    } catch (error) {
      if (request !== revision) return;
      update({
        status: "error",
        models: catalog.models,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })().finally(() => { pending = null; });
  return pending;
}

export function prefetchCursorConnection() {
  if (catalog.enabled) void refreshCursorConnection();
}

export function disconnectCursor() {
  ++revision;
  catalog = { ...catalog, enabled: false };
  save();
  update({ status: "disconnected", models: catalog.models });
}
