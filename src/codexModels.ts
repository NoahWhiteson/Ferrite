import { invoke } from "@tauri-apps/api/core";
import { getModel, type ModelId, type ModelProvider } from "./models";
import { ensureOpenAiChatGptSession, hasOpenAiChatGptLink } from "./openaiSession";

const STORAGE_KEY = "ade-codex-models-cache";
const CACHE_VERSION = 1;

export type CodexCatalogModel = {
  slug: string;
  displayName: string;
};

type CachedCatalog = {
  version: number;
  accountId: string | null;
  fetchedAt: number;
  clientVersion: string;
  models: CodexCatalogModel[];
};

const listeners = new Set<() => void>();

let snapshot: CodexCatalogModel[] | null = loadInitial();

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function notify() {
  listeners.forEach((l) => l());
}

function normalizeAccountId(accountId?: string | null): string | null {
  const id = accountId?.trim();
  return id ? id : null;
}

function readCache(accountId?: string | null): CodexCatalogModel[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedCatalog;
    if (parsed.version !== CACHE_VERSION || !Array.isArray(parsed.models)) {
      return null;
    }
    const current = normalizeAccountId(accountId);
    if (parsed.accountId !== current) return null;
    return parsed.models;
  } catch {
    return null;
  }
}

function loadInitial(): CodexCatalogModel[] | null {
  return readCache();
}

function saveCache(models: CodexCatalogModel[], accountId?: string | null, clientVersion = "") {
  const payload: CachedCatalog = {
    version: CACHE_VERSION,
    accountId: normalizeAccountId(accountId),
    fetchedAt: Date.now(),
    clientVersion,
    models,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* quota */
  }
  snapshot = models;
  notify();
}

export function clearCodexModelsCache(): void {
  localStorage.removeItem(STORAGE_KEY);
  snapshot = null;
  notify();
}

export function subscribeCodexModelCatalog(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCodexModelCatalog(): CodexCatalogModel[] | null {
  return snapshot;
}

export function codexSlugSet(): ReadonlySet<string> | null {
  if (!snapshot?.length) return null;
  return new Set(snapshot.map((m) => m.slug));
}

export function codexCatalogDisplayName(slug: string): string | null {
  return snapshot?.find((m) => m.slug === slug)?.displayName ?? null;
}

/** Slug sent to Codex `/codex/responses` — matches Ferrite model ids. */
export function resolveCodexApiModel(id: ModelId): string {
  const def = getModel(id);
  if (def.provider !== "openai") {
    return "gpt-6.2-sol";
  }
  const slugs = codexSlugSet();
  if (slugs && !slugs.has(id)) {
    const fallback = snapshot?.[0]?.slug;
    if (fallback) return fallback;
  }
  return id;
}

export function searchGateCodexModel(id: ModelId): string {
  const slugs = codexSlugSet();
  const prefer: ModelId[] = ["gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol", "gpt-6.2-astra"];
  for (const candidate of prefer) {
    if (slugs?.has(candidate)) return candidate;
    if (getModel(candidate).provider === "openai" && !slugs) return candidate;
  }
  if (slugs?.size) return [...slugs][0];
  return resolveCodexApiModel(id);
}

export function isOpenAiModelInCodexCatalog(id: ModelId): boolean {
  const slugs = codexSlugSet();
  if (!slugs) return true;
  if (getModel(id).provider !== "openai") return true;
  return slugs.has(id);
}

export function filterModelsForCodexSubscription<T extends { id: ModelId; provider: ModelProvider }>(
  models: T[],
): T[] {
  if (!hasOpenAiChatGptLink()) return models;
  const slugs = codexSlugSet();
  if (!slugs) return models;
  return models.filter((m) => m.provider !== "openai" || slugs.has(m.id));
}

export function modelLabelForPicker(id: ModelId): string {
  const def = getModel(id);
  if (def.provider === "openai" && hasOpenAiChatGptLink()) {
    return codexCatalogDisplayName(id) ?? def.label;
  }
  return def.label;
}

export async function prefetchCodexModelCatalog(): Promise<CodexCatalogModel[] | null> {
  if (!isTauri() || !hasOpenAiChatGptLink()) return null;
  try {
    const session = await ensureOpenAiChatGptSession();
    const accountId = session.accountId || undefined;
    const res = await invoke<{
      clientVersion: string;
      models: Array<{ slug: string; displayName: string }>;
    }>("fetch_codex_models", {
      accessToken: session.accessToken,
      accountId: accountId ?? null,
    });
    const models = res.models.map((m) => ({
      slug: m.slug,
      displayName: m.displayName,
    }));
    saveCache(models, accountId, res.clientVersion);
    return models;
  } catch {
    return readCache();
  }
}