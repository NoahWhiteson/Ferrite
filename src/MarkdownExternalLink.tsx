import type { ReactNode } from "react";
import { faviconUrlForHref } from "./siteFavicon";

type Props = {
  href?: string;
  children?: ReactNode;
  className?: string;
};

export function MarkdownExternalLink({ href, children, className }: Props) {
  const url = href?.trim() ?? "";
  const favicon = url ? faviconUrlForHref(url) : null;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={["ade-markdown__link", className].filter(Boolean).join(" ")}
    >
      {favicon ? (
        <img
          src={favicon}
          alt=""
          width={14}
          height={14}
          className="ade-markdown__favicon"
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : null}
      <span className="ade-markdown__link-text">{children}</span>
    </a>
  );
}