import { Anthropic } from "./Anthropic";
import { CursorLogo } from "./CursorLogo";
import { DeepSeek } from "./DeepSeek";
import { Grok } from "./Grok";
import { OpenAI } from "./OpenAI";
import geminiLogo from "./assets/gemini.svg";
import opencodeLogo from "./assets/opencode.svg";
import { MODEL_SOURCE_LABELS, type ModelBrand, type ModelSource } from "./models";

type Props = {
  provider: ModelSource;
  brand?: ModelBrand;
  showProviderBadge?: boolean;
};

// SVGs in model-brands are distributed by SVGL with the accompanying notice.
const brandAssets = import.meta.glob<string>("./assets/model-brands/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});

const brandInitials: Partial<Record<ModelBrand, string>> = {
  zai: "Z",
  minimax: "M",
  xiaomi: "Mi",
  hunyuan: "HY",
  subq: "SQ",
};

function BundledBrandLogo({ brand }: { brand: ModelBrand }) {
  const logo = brandAssets[`./assets/model-brands/${brand}.svg`];
  const light = brandAssets[`./assets/model-brands/${brand}-light.svg`];
  const dark = brandAssets[`./assets/model-brands/${brand}-dark.svg`];
  if (logo) return <img className="model-brand-logo" src={logo} alt="" />;
  if (light && dark) {
    return (
      <>
        <img className="model-brand-logo model-brand-logo--light" src={light} alt="" />
        <img className="model-brand-logo model-brand-logo--dark" src={dark} alt="" />
      </>
    );
  }
  return <span className="model-brand-icon__letter" aria-hidden="true">{brandInitials[brand] ?? "✦"}</span>;
}

export function ModelBrandIcon({ brand }: { brand: ModelBrand }) {
  return <span className="model-brand-icon" aria-hidden="true"><BrandMark brand={brand} /></span>;
}

function BrandMark({ brand }: { brand: ModelBrand }) {
  switch (brand) {
    case "anthropic": return <Anthropic />;
    case "deepseek": return <DeepSeek />;
    case "openai": return <OpenAI />;
    case "cursor": return <CursorLogo />;
    case "opencode": return <img src={opencodeLogo} alt="" />;
    case "google": return <img src={geminiLogo} alt="" />;
    case "xai": return <Grok />;
    default: return <BundledBrandLogo brand={brand} />;
  }
}

export function ModelIcon({ provider, brand = provider, showProviderBadge = true }: Props) {
  if (provider !== "cursor" && provider !== "opencode") return <BrandMark brand={brand} />;
  const label = `Provided via ${MODEL_SOURCE_LABELS[provider]}`;
  return (
    <span className="model-brand-icon" title={showProviderBadge && brand === provider ? label : undefined}>
      <BrandMark brand={brand} />
      {showProviderBadge && brand !== provider ? (
        <span className="model-brand-icon__provider" title={label} role="img" aria-label={label}>
          <BrandMark brand={provider} />
        </span>
      ) : null}
    </span>
  );
}
