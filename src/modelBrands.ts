export const MODEL_BRAND_LABELS = {
  openai: "GPT & Codex",
  anthropic: "Claude",
  deepseek: "DeepSeek",
  google: "Gemini & Gemma",
  xai: "Grok",
  cursor: "Cursor",
  opencode: "OpenCode",
  kimi: "Kimi",
  qwen: "Qwen",
  mistral: "Mistral",
  nvidia: "NVIDIA",
  muse: "Muse",
  meta: "Llama",
  zai: "GLM",
  minimax: "MiniMax",
  xiaomi: "MiMo",
  hunyuan: "Hunyuan",
  subq: "SubQ",
  amazon: "Amazon Nova",
  perplexity: "Perplexity",
  cohere: "Cohere",
  other: "Other models",
} as const;

export type ModelBrand = keyof typeof MODEL_BRAND_LABELS;

const MODEL_BRAND_MATCHES: readonly [ModelBrand, RegExp][] = [
  ["opencode", /\bbig[-\s]+pickle\b/],
  ["anthropic", /\b(claude|anthropic|sonnet|opus|haiku|fable)\b/],
  ["openai", /\b(gpt|openai|codex|o[134])\b/],
  ["deepseek", /\bdeep[-\s]?seek\b/],
  ["google", /\b(gemini|gemma|google)\b/],
  ["xai", /\b(grok|x[.\s-]?ai)\b/],
  ["cursor", /^(auto|composer|cursor)\b/],
  ["kimi", /\b(kimi|moonshot(?:ai)?)\b/],
  ["qwen", /\b(qwen\w*|qwq|qvq|alibaba)\b/],
  ["mistral", /\b(mistral|codestral|devstral|magistral|mixtral|ministral)\b/],
  ["nvidia", /\b(nemotron|nvidia)\b/],
  ["muse", /\bmuse(?:[-\s]+spark)?\b/],
  ["meta", /\b(llama|meta)\b/],
  ["zai", /\b(glm|z[.\s-]?ai|zhipu)\b/],
  ["minimax", /\bmini[-\s]?max\b/],
  ["xiaomi", /\b(mi[-\s]?mo|xiaomi)\b/],
  ["hunyuan", /\b(hy[1-9]\d*|hunyuan|tencent)\b/],
  ["subq", /\b(subq|subquadratic)\b/],
  ["amazon", /\b(amazon|nova[-\s]+(?:lite|pro|micro|premier|sonic))\b/],
  ["perplexity", /\b(perplexity|sonar)\b/],
  ["cohere", /\b(cohere|command[-\s]+[ar])\b/],
];

export function modelBrand(id: string, name: string): ModelBrand {
  const identity = `${id} ${name}`.toLowerCase();
  return MODEL_BRAND_MATCHES.find(([, pattern]) => pattern.test(identity))?.[0] ?? "other";
}
