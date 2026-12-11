import { invoke } from "@tauri-apps/api/core";
import { isTauriApp } from "./projectPaths";

type OpenCodeCatalogModel = { id: string; name: string };
type Probe = {
  status: "missing" | "noModels" | "connected";
  models?: OpenCodeCatalogModel[];
};
type Connection = {
  status: Probe["status"] | "disconnected" | "checking" | "error";
  models: readonly OpenCodeCatalogModel[];
  error?: string;
};

const STORAGE_KEY = "ade-opencode-connection";
const listeners = new Set<() => void>();
let saved = readSaved();
let snapshot: Connection = {
  status: saved.enabled ? "checking" : "disconnected",
  models: saved.models,
};
let revision = 0;
let checkedWorkspace: string | null = null;

function readSaved(): { enabled: boolean; models: OpenCodeCatalogModel[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved && Array.isArray(saved.models)) {
      return {
        enabled: saved.enabled === true,
        models: saved.models.filter(
          (model: OpenCodeCatalogModel) => typeof model?.id === "string" && typeof model?.name === "string",
        ),
      };
    }
  } catch {
    // A missing or damaged cache can be rebuilt from OpenCode.
  }
  return { enabled: false, models: [] };
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // The connection remains available in this session.
  }
}

function update(next: Connection) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribeOpenCodeConnection(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getOpenCodeConnection(): Connection {
  return snapshot;
}

export async function refreshOpenCodeConnection(workspace: string): Promise<void> {
  if (!isTauriApp()) return;
  const request = ++revision;
  checkedWorkspace = workspace;
  update({ status: "checking", models: saved.models });
  try {
    const result = await invoke<Probe>("opencode_connection", { workspace });
    if (request !== revision) return;
    if (result.status === "connected") {
      const models = [...new Map((result.models ?? []).map((model) => [model.id, model])).values()];
      saved = { enabled: true, models };
      persist();
    }
    update({ status: result.status, models: saved.models });
  } catch (error) {
    if (request !== revision) return;
    update({
      status: "error",
      models: saved.models,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export function prefetchOpenCodeConnection(workspace: string) {
  if (saved.enabled && workspace && workspace !== checkedWorkspace) {
    void refreshOpenCodeConnection(workspace);
  }
}

export function disconnectOpenCode() {
  ++revision;
  checkedWorkspace = null;
  saved = { ...saved, enabled: false };
  persist();
  update({ status: "disconnected", models: saved.models });
}
