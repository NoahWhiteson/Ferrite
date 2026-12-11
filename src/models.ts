import { getCursorConnection } from "./cursorConnection";
import { getOpenCodeConnection } from "./opencodeConnection";
import { modelBrand, type ModelBrand } from "./modelBrands";
import { isFlagshipModel, LEGACY_MODEL_ALIASES, normalizeModelId } from "./flagshipModels";

export type { ModelBrand } from "./modelBrands";

export type ModelProvider = "openai" | "anthropic" | "deepseek" | "google";
export type AgentProvider = "cursor" | "opencode";
export type ModelSource = ModelProvider | AgentProvider;
export type AgentModelId = `${AgentProvider}:${string}`;

export const MODEL_SOURCE_LABELS: Record<ModelSource, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
  google: "Google",
  cursor: "Cursor",
  opencode: "OpenCode",
};

export type ModelId =
  | "gpt-6.1-terra"
  | "gpt-6.2-sol"
  | "gpt-6.2-astra"
  | "claude-sonnet-5-5"
  | "claude-opus-5-5"
  | "claude-fable-5-2"
  | "deepseek-v4-pro"
  | "gemini-2.5-pro"
  | AgentModelId;

export type ModelDef = {
  id: ModelId;
  label: string;
  provider: ModelSource;
  upstreamProvider?: string;
  brand?: ModelBrand;
  points: number;
};

export const MODEL_GROUPS: {
  provider: ModelProvider;
  title: string;
  models: ModelDef[];
}[] = [
  {
    provider: "openai",
    title: "OpenAI",
    models: [
      {
        id: "gpt-6.1-terra",
        label: "GPT-6.1 Terra",
        provider: "openai",
        points: 3,
      },
      {
        id: "gpt-6.2-sol",
        label: "GPT-6.2 Sol",
        provider: "openai",
        points: 5,
      },
      {
        id: "gpt-6.2-astra",
        label: "GPT-6.2 Astra",
        provider: "openai",
        points: 10,
      },
    ],
  },
  {
    provider: "anthropic",
    title: "Anthropic",
    models: [
      {
        id: "claude-sonnet-5-5",
        label: "Claude Sonnet 5.5",
        provider: "anthropic",
        points: 4,
      },
      {
        id: "claude-opus-5-5",
        label: "Claude Opus 5.5",
        provider: "anthropic",
        points: 8,
      },
      {
        id: "claude-fable-5-2",
        label: "Claude Fable 5.2",
        provider: "anthropic",
        points: 10,
      },
    ],
  },
  {
    provider: "deepseek",
    title: "DeepSeek",
    models: [
      {
        id: "deepseek-v4-pro",
        label: "DeepSeek V4 Pro",
        provider: "deepseek",
        points: 4,
      },
    ],
  },
  {
    provider: "google",
    title: "Google",
    models: [
      {
        id: "gemini-2.5-pro",
        label: "Gemini 2.5 Pro",
        provider: "google",
        brand: "google",
        points: 5,
      },
    ],
  },
];

export const ALL_MODELS = MODEL_GROUPS.flatMap((g) => g.models);

export const DEFAULT_MODEL_ID: ModelId = "gpt-6.2-sol";

const MODEL_IDS = new Set<ModelId>(ALL_MODELS.map((m) => m.id));

export function agentModelRoute(id: string): { provider: AgentProvider; slug: string } | null {
  const separator = id.indexOf(":");
  const provider = id.slice(0, separator);
  const slug = id.slice(separator + 1);
  if ((provider === "cursor" || provider === "opencode") && slug) return { provider, slug };
  return null;
}

export function isModelId(value: string): value is ModelId {
  return (
    MODEL_IDS.has(value as ModelId) ||
    value in LEGACY_MODEL_ALIASES ||
    agentModelRoute(value) !== null
  );
}

export function resolveModelId(value: string): ModelId {
  const aliased = normalizeModelId(value);
  if (aliased && MODEL_IDS.has(aliased as ModelId)) return aliased as ModelId;
  if (MODEL_IDS.has(value as ModelId)) return value as ModelId;
  if (agentModelRoute(value)) return value as ModelId;
  return DEFAULT_MODEL_ID;
}

function agentConnection(provider: AgentProvider) {
  return provider === "cursor" ? getCursorConnection() : getOpenCodeConnection();
}

function agentModel(provider: AgentProvider, id: string, name: string): ModelDef {
  let label = name;
  let upstreamProvider: string | undefined;
  if (provider === "opencode") {
    // OpenCode v2 ACP reports names as “Provider / Model” and IDs as provider/model.
    const separator = name.indexOf(" / ");
    upstreamProvider = separator >= 0 ? name.slice(0, separator) : id.split("/")[0];
    if (separator >= 0) label = name.slice(separator + 3);
  }
  return {
    id: `${provider}:${id}`,
    label,
    provider,
    upstreamProvider,
    brand: modelBrand(id.split("/").pop() ?? id, label),
    points: 0,
  };
}

export function getModelGroups() {
  const agents: AgentProvider[] = ["cursor", "opencode"];
  const routed = agents
    .flatMap((provider) => {
      const { status, models } = agentConnection(provider);
      return status === "connected"
        ? models.map(({ id, name }) => agentModel(provider, id, name))
        : [];
    })
    .filter(isFlagshipModel);
  const groups = MODEL_GROUPS.map((group) => ({
    ...group,
    models: [...group.models, ...routed.filter((model) => model.brand === group.provider)],
  }));
  return [
    ...groups,
    ...agents.flatMap((provider) => {
      const models = routed.filter(
        (model) =>
          model.provider === provider &&
          !MODEL_GROUPS.some((group) => group.provider === model.brand),
      );
      return models.length
        ? [{ provider, title: `More models via ${MODEL_SOURCE_LABELS[provider]}`, models }]
        : [];
    }),
  ];
}

export function getAvailableModels(): ModelDef[] {
  return getModelGroups()
    .flatMap((group) => group.models)
    .filter(isFlagshipModel);
}

export function isAgentModelAvailable({ provider, slug }: { provider: AgentProvider; slug: string }): boolean {
  const { status, models } = agentConnection(provider);
  return status === "connected" && models.some((model) => model.id === slug);
}

export function getModel(id: ModelId | string): ModelDef {
  const normalized = resolveModelId(id);
  const route = agentModelRoute(normalized);
  if (route) {
    const { provider, slug } = route;
    const model = agentConnection(provider).models.find((entry) => entry.id === slug);
    return agentModel(provider, slug, model?.name ?? slug);
  }
  const found = ALL_MODELS.find((m) => m.id === normalized);
  if (found) return found;
  const fallback = ALL_MODELS.find((m) => m.id === DEFAULT_MODEL_ID);
  return fallback ?? ALL_MODELS[0];
}
