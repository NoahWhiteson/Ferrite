import { modelBrand, type ModelBrand } from "./modelBrands";
import { agentModelRoute, type ModelDef } from "./models";

/** Brands shown in the composer (excludes GLM, MiMo, Hunyuan, SubQ, etc.). */
const FLAGSHIP_BRANDS = new Set<ModelBrand>([
  "openai",
  "anthropic",
  "deepseek",
  "google",
  "xai",
  "cursor",
]);

const BLOCKED_IDENTITY =
  /\b(glm|zhipu|z\.ai|mimo|mi-mo|hunyuan|hy\d|subq|subquadratic|qwen|kimi|moonshot|mistral|codestral|mixtral|llama|meta[-/]|nova[-\s]|sonar|perplexity|cohere|command[-\s]?[ar]|nemotron|muse|gemma|minimax|mini[-\s]?max)\b/i;

const BLOCKED_TIER =
  /\b(flash[-\s]?lite|nano|micro|8b|7b|1b|small|tiny|distill|instruct[-\s]?tiny)\b/i;

export const FLAGSHIP_MODEL_IDS = new Set<string>([
  "gpt-6.1-terra",
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "claude-sonnet-5-5",
  "claude-opus-5-5",
  "claude-fable-5-2",
  "deepseek-v4-pro",
  "gemini-2.5-pro",
]);

/** Older picker ids → current flagship default. */
export const LEGACY_MODEL_ALIASES: Record<string, string> = {
  "gpt-6-luna": "gpt-6.2-sol",
  "claude-haiku-5-5": "claude-sonnet-5-5",
  "claude-fable-5-1": "claude-fable-5-2",
  "deepseek-flash": "deepseek-v4-pro",
};

function modelIdentity(model: ModelDef): string {
  const route = agentModelRoute(model.id);
  const slug = route?.slug ?? model.id;
  return `${slug} ${model.label} ${model.upstreamProvider ?? ""}`.toLowerCase();
}

function allowAgentModel(model: ModelDef): boolean {
  const brand =
    model.brand ??
    modelBrand(
      agentModelRoute(model.id)?.slug ?? model.id,
      model.label,
    );
  if (!FLAGSHIP_BRANDS.has(brand)) return false;
  const identity = modelIdentity(model);
  if (BLOCKED_IDENTITY.test(identity)) return false;
  if (BLOCKED_TIER.test(identity)) return false;
  if (/\bhaiku\b/i.test(identity) && brand === "anthropic") return false;
  if (/\bflash\b/i.test(identity) && brand !== "google") return false;
  return true;
}

export function isFlagshipModel(model: ModelDef): boolean {
  if (agentModelRoute(model.id)) return allowAgentModel(model);
  return FLAGSHIP_MODEL_IDS.has(model.id);
}

export function normalizeModelId(id: string): string | null {
  if (LEGACY_MODEL_ALIASES[id]) return LEGACY_MODEL_ALIASES[id] ?? null;
  return null;
}