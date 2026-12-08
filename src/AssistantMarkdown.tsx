import {
  useCallback,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick01Icon } from "@hugeicons/core-free-icons";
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

function textFromMarkdownNode(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textFromMarkdownNode).join("");
  if (typeof node === "object" && "props" in node) {
    const el = node as ReactElement<{ children?: ReactNode }>;
    return textFromMarkdownNode(el.props.children);
  }
  return "";
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  const source = useMemo(
    () => textFromMarkdownNode(children).replace(/\n$/, ""),
    [children],
  );
  const [copied, setCopied] = useState(false);

  const onCopy = useCallback(async () => {
    if (!source) return;
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  }, [source]);

  return (
    <div className="ade-markdown__code-block">
      <button
        type="button"
        className="ade-markdown__copy-btn"
        onClick={() => void onCopy()}
        aria-label={copied ? "Copied" : "Copy code"}
      >
        <HugeiconsIcon
          icon={copied ? Tick01Icon : Copy01Icon}
          size={15}
          strokeWidth={2}
        />
      </button>
      <pre className="ade-markdown__pre">{children}</pre>
    </div>
  );
}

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
  pre: ({ children }) => <MarkdownPre>{children}</MarkdownPre>,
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