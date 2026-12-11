import {
  filterModelsForCodexSubscription,
  subscribeCodexModelCatalog,
} from "./codexModels";
import {
  ALL_MODELS,
  getAvailableModels,
  agentModelRoute,
  isAgentModelAvailable,
  isModelId,
  resolveModelId,
  type ModelDef,
  type ModelId,
} from "./models";
import { subscribeCursorConnection } from "./cursorConnection";
import { subscribeOpenCodeConnection } from "./opencodeConnection";

const STORAGE_KEY = "ade-model-visibility";

type Stored = {
  hiddenIds: ModelId[];
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function readHiddenFromStorage(): ModelId[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (!Array.isArray(parsed.hiddenIds)) return [];
    return parsed.hiddenIds.filter((id): id is ModelId => typeof id === "string" && isModelId(id));
  } catch {
    return [];
  }
}

function buildVisibleSet(hiddenIds: ModelId[]): ReadonlySet<ModelId> {
  const hidden = new Set(hiddenIds);
  const visible = new Set(
    getAvailableModels().map((m) => m.id).filter((id) => !hidden.has(id)),
  );
  if (!visible.size) visible.add(ALL_MODELS[0].id);
  return visible;
}

let hiddenIds: ModelId[] = readHiddenFromStorage();
let cachedVisibleSet: ReadonlySet<ModelId> = buildVisibleSet(hiddenIds);

export function subscribeModelVisibility(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getModelVisibilitySnapshot(): ReadonlySet<ModelId> {
  return cachedVisibleSet;
}

export function getHiddenModelIds(): ModelId[] {
  return [...hiddenIds];
}

export function isModelVisible(id: ModelId): boolean {
  return cachedVisibleSet.has(id);
}

export function getVisibleModels(): ModelDef[] {
  return filterModelsForCodexSubscription(
    getAvailableModels().filter((m) => cachedVisibleSet.has(m.id)),
  );
}

export function visibleModelCount(): number {
  return cachedVisibleSet.size;
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ hiddenIds }));
  cachedVisibleSet = buildVisibleSet(hiddenIds);
  notify();
}

export function setModelVisible(id: ModelId, visible: boolean) {
  const hidden = new Set(hiddenIds);
  if (visible) {
    hidden.delete(id);
  } else if (cachedVisibleSet.size <= 1) {
    return;
  } else {
    hidden.add(id);
  }
  hiddenIds = [...hidden];
  persist();
}

export function resolveVisibleModelId(id: ModelId): ModelId {
  id = resolveModelId(id);
  // Keep the chosen account when its connection needs attention.
  const route = agentModelRoute(id);
  if (route && !isAgentModelAvailable(route)) return id;
  const visible = getVisibleModels();
  if (visible.some((m) => m.id === id)) return id;
  return visible[0]?.id ?? ALL_MODELS[0].id;
}

function refreshVisibleModels() {
  cachedVisibleSet = buildVisibleSet(hiddenIds);
  notify();
}

subscribeCodexModelCatalog(refreshVisibleModels);
subscribeCursorConnection(refreshVisibleModels);
subscribeOpenCodeConnection(refreshVisibleModels);
