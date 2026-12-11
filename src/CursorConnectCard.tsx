import { useSyncExternalStore } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  disconnectCursor,
  getCursorConnection,
  refreshCursorConnection,
  subscribeCursorConnection,
} from "./cursorConnection";
import { CursorLogo } from "./CursorLogo";
import { isTauriApp } from "./projectPaths";

export function CursorConnectCard() {
  const { status, models, error } = useSyncExternalStore(
    subscribeCursorConnection,
    getCursorConnection,
    getCursorConnection,
  );
  const desktop = isTauriApp();
  const busy = status === "checking" || status === "signingIn";
  const connected = status === "connected";
  const needsLogin = status === "signedOut";
  const buttonLabel = connected ? "Refresh models" : needsLogin ? "Sign in to Cursor" : "Connect Cursor";

  return (
    <div className="provider-card">
      <div className="agent-provider">
        <span className="agent-provider__logo"><CursorLogo /></span>
        <div className="settings-row__text">
          <span className="settings-row__title">Cursor</span>
          <span className="settings-row__desc" role="status">
            {!desktop ? "Connect from the Ferrite desktop app."
              : connected ? `${models.length} models available through your Cursor account.`
                : status === "checking" ? "Checking Cursor Agent…"
                  : status === "signingIn" ? "Finish signing in in your browser."
                    : status === "missing" ? "Install the Cursor Agent CLI, then connect."
                      : needsLogin ? "Sign in to your Cursor account to load its models."
                        : error ?? "Use the models available through your Cursor account."}
          </span>
        </div>
        <div className="agent-provider__actions">
          {status === "missing" ? (
            <button
              className="provider-link agent-provider__link"
              type="button"
              onClick={() => void openUrl("https://cursor.com/cli")}
            >
              Get Cursor CLI
            </button>
          ) : null}
          <button
            className="settings-btn settings-btn--accent"
            type="button"
            disabled={!desktop || busy}
            onClick={() => void refreshCursorConnection(needsLogin)}
          >
            {buttonLabel}
          </button>
          {connected ? (
            <button className="settings-btn settings-btn--muted" type="button" onClick={disconnectCursor}>
              Disconnect
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
