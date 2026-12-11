import { useRef, useState } from "react";
import { Modal } from "./Modal";
import { JevLogo } from "./JevLogo";
import { validateTypesafeToken } from "./jevSystemOne";
import { saveJevTypesafeToken } from "./jevTokenStore";

type Props = {
  open: boolean;
  onClose: () => void;
  onConnected: () => void;
};

export function JevTokenModal({ open, onClose, onConnected }: Props) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const dismiss = () => {
    if (busy) return;
    setDraft("");
    setError(null);
    onClose();
  };

  const connect = async () => {
    const token = draft.trim();
    if (token.length < 8) {
      setError("Enter a valid TypeSafe API key.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await validateTypesafeToken(token);
      saveJevTypesafeToken(token);
      setDraft("");
      onConnected();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={dismiss}
      title="Token Optimization Via Jev"
      meta={
        <span className="jev-token-modal__brand">
          <JevLogo size={28} />
          <span className="jev-token-modal__brand-text">
            Token Optimization Via Jev
          </span>
        </span>
      }
      width={400}
      initialFocusRef={inputRef}
      panelClassName="jev-token-modal"
    >
      <p className="jev-token-modal__lead">
        Paste your TypeSafe API key. Ferrite stores it on this device only and
        never shows it again.
      </p>
      <div className="provider-api-form">
        <input
          ref={inputRef}
          type="password"
          className="settings-input"
          placeholder="TypeSafe API key"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoComplete="off"
          aria-label="TypeSafe API key"
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === "Enter") void connect();
          }}
        />
        <button
          type="button"
          className="settings-btn settings-btn--accent"
          disabled={busy || draft.trim().length < 8}
          onClick={() => void connect()}
        >
          {busy ? "Verifying…" : "Save & enable"}
        </button>
      </div>
      {error ? (
        <p className="provider-card__error" role="alert">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}