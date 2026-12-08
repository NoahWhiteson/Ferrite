import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { TabKeycap } from "./TabKeycap";
import { userReplyForOffer } from "./followUpOffer";

type Props = {
  offer: string;
  acceptMessage?: string;
  active?: boolean;
  onSend: (userMessage: string) => void;
};

export function FollowUpOfferTab({
  offer,
  acceptMessage,
  active = false,
  onSend,
}: Props) {
  const reply = acceptMessage?.trim() || userReplyForOffer(offer);

  return (
    <div
      className={`follow-up-offer${active ? " follow-up-offer--active" : " follow-up-offer--stale"}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="follow-up-offer__p">
              {children}
              <button
                type="button"
                className="follow-up-offer__tab"
                disabled={!active}
                tabIndex={-1}
                title={active ? `Send: ${reply}` : undefined}
                aria-label={
                  active
                    ? `Accept suggestion (Tab). Sends: ${reply}`
                    : "Suggestion expired"
                }
                onClick={() => {
                  if (active) onSend(reply);
                }}
              >
                <TabKeycap />
              </button>
            </p>
          ),
        }}
      >
        {offer}
      </ReactMarkdown>
    </div>
  );
}