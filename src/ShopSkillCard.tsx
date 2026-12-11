import { useState } from "react";
import { formatSkillSize } from "./skillFormat";
import type { SkillCatalogItem } from "./skillTypes";

function CheckIcon() {
  return (
    <svg
      className="shop-skill-card__check-icon"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M8 12.5 10.5 15 16 9.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type Props = {
  skill: SkillCatalogItem;
  installed: boolean;
  installing: boolean;
  onInstall: () => void;
};

export function ShopSkillCard({
  skill,
  installed,
  installing,
  onInstall,
}: Props) {
  const [thumbOk, setThumbOk] = useState(true);
  const highlights = skill.highlights ?? [];

  return (
    <article className="shop-skill-card">
      <div className="shop-skill-card__media">
        {thumbOk ? (
          <img
            className="shop-skill-card__thumb"
            src={skill.thumbnailSrc}
            alt=""
            onError={() => setThumbOk(false)}
          />
        ) : (
          <div className="shop-skill-card__thumb-placeholder" aria-hidden>
            <span className="shop-skill-card__thumb-placeholder-label">
              Thumbnail
            </span>
          </div>
        )}
      </div>

      <div className="shop-skill-card__head">
        <h3 className="shop-skill-card__title">{skill.name}</h3>
        <span className="shop-skill-card__badge">Free</span>
      </div>

      <p className="shop-skill-card__byline">
        Uploaded by {skill.uploadedBy} · {formatSkillSize(skill.sizeBytes)}
      </p>
      <p className="shop-skill-card__desc">{skill.description}</p>

      {highlights.length > 0 ? (
        <div className="shop-skill-card__includes">
          <p className="shop-skill-card__includes-label">What you get:</p>
          <ul className="shop-skill-card__includes-list">
            {highlights.map((line) => (
              <li key={line}>
                <CheckIcon />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <button
        type="button"
        className="shop-skill-card__btn"
        disabled={installed || installing}
        onClick={onInstall}
      >
        {skill.builtIn ? "Built in" : installed ? "Installed" : installing ? "Installing…" : "Install"}
      </button>
    </article>
  );
}