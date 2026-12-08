export type ModelProvider = "openai" | "anthropic" | "deepseek";

export type ModelId =
  | "gpt-6-luna"
  | "gpt-6.1-terra"
  | "gpt-6.2-sol"
  | "gpt-6.2-astra"
  | "claude-haiku-5-5"
  | "claude-sonnet-5-5"
  | "claude-opus-5-5"
  | "claude-fable-5-1"
  | "claude-fable-5-2"
  | "deepseek-flash"
  | "deepseek-v4-pro";

export type ModelDef = {
  id: ModelId;
  label: string;
  provider: ModelProvider;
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
      { id: "gpt-6-luna", label: "GPT-6 Luna", provider: "openai", points: 1 },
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
        id: "claude-haiku-5-5",
        label: "Claude Haiku 5.5",
        provider: "anthropic",
        points: 1,
      },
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
        id: "claude-fable-5-1",
        label: "Claude Fable 5.1",
        provider: "anthropic",
        points: 9,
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
        id: "deepseek-flash",
        label: "DeepSeek V4.1 Flash",
        provider: "deepseek",
        points: 1,
      },
      {
        id: "deepseek-v4-pro",
        label: "DeepSeek V4 Pro",
        provider: "deepseek",
        points: 4,
      },
    ],
  },
];

export const ALL_MODELS = MODEL_GROUPS.flatMap((g) => g.models);

export const DEFAULT_MODEL_ID: ModelId = "gpt-6.2-sol";

const MODEL_IDS = new Set<ModelId>(ALL_MODELS.map((m) => m.id));

export function isModelId(value: string): value is ModelId {
  return MODEL_IDS.has(value as ModelId);
}

export function getModel(id: ModelId): ModelDef {
  const found = ALL_MODELS.find((m) => m.id === id);
  if (found) return found;
  const fallback = ALL_MODELS.find((m) => m.id === DEFAULT_MODEL_ID);
  return fallback ?? ALL_MODELS[0];
}