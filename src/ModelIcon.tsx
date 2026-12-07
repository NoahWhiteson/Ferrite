import { Anthropic } from "./Anthropic";
import { DeepSeek } from "./DeepSeek";
import { OpenAI } from "./OpenAI";
import type { ModelProvider } from "./models";

type Props = {
  provider: ModelProvider;
};

export function ModelIcon({ provider }: Props) {
  if (provider === "anthropic") return <Anthropic />;
  if (provider === "deepseek") return <DeepSeek />;
  return <OpenAI />;
}