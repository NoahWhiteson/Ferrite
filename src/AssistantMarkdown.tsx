import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { FollowUpOfferTab } from "./FollowUpOfferTab";
import { splitTrailingFollowUpOffer } from "./followUpOffer";
import { MarkdownExternalLink } from "./MarkdownExternalLink";

type Props = {
  content: string;
  className?: string;
  followUpOffers?: boolean;
  followUpActive?: boolean;
  onAcceptFollowUp?: (userMessage: string) => void;
};

const markdownComponents: Components = {
  a: ({ href, children }) => (
    <MarkdownExternalLink href={href}>{children}</MarkdownExternalLink>
  ),
  code: ({ className, children, ...rest }) => {
    const block = /language-(\w+)/.test(className ?? "");
    if (block) {
      return (
        <code className={className} {...rest}>
          {children}
        </code>
      );
    }
    return (
      <code className="ade-markdown__inline-code" {...rest}>
        {children}
      </code>
    );
  },
  pre: ({ children }) => <pre className="ade-markdown__pre">{children}</pre>,
  table: ({ children }) => (
    <div className="ade-markdown__table-wrap">
      <table>{children}</table>
    </div>
  ),
};

function normalizeAssistantMarkdown(content: string): string {
  return content
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/(\n[-*+] .+)\n\n+(?=[-*+] )/g, "$1\n")
    .replace(/(\n\d+\. .+)\n\n+(?=\d+\. )/g, "$1\n")
    .trimEnd();
}

export function AssistantMarkdown({
  content,
  className,
  followUpOffers = false,
  followUpActive = false,
  onAcceptFollowUp,
}: Props) {
  const normalized = normalizeAssistantMarkdown(content);
  if (!normalized.trim()) return null;

  const canOffer = followUpOffers && onAcceptFollowUp;
  const { body, offer } = canOffer
    ? splitTrailingFollowUpOffer(normalized)
    : { body: normalized, offer: null };

  const showTab = Boolean(offer);

  return (
    <div className={["ade-markdown", className].filter(Boolean).join(" ")}>
      {showTab ? (
        <>
          {body.trim() ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={markdownComponents}
            >
              {body}
            </ReactMarkdown>
          ) : null}
          <FollowUpOfferTab
            offer={offer!}
            active={followUpActive}
            onSend={onAcceptFollowUp!}
          />
        </>
      ) : (
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[rehypeKatex]}
          components={markdownComponents}
        >
          {normalized}
        </ReactMarkdown>
      )}
    </div>
  );
}