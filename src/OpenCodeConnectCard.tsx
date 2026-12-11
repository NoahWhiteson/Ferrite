import { useSyncExternalStore } from "react";
import logo from "./assets/opencode.svg";
import { openExternalUrl } from "./modelProviders";
import {
  disconnectOpenCode,
  getOpenCodeConnection,
  refreshOpenCodeConnection,
  subscribeOpenCodeConnection,
} from "./opencodeConnection";
import { isTauriApp } from "./projectPaths";

export function OpenCodeConnectCard({ workspacePath }: { workspacePath: string }) {
  const { status, models, error } = useSyncExternalStore(
    subscribeOpenCodeConnection,
    getOpenCodeConnection,
    getOpenCodeConnection,
  );
  const desktop = isTauriApp();
  const connected = status === "connected";
  const descriptions = {
    checking: "Loading models for this workspace…",
    connected: `${models.length} models available through OpenCode.`,
    disconnected: "Use your configured OpenCode models and accounts.",
    missing: "Install the OpenCode CLI, then connect.",
    noModels: "This workspace has no enabled OpenCode models. Configure a provider in OpenCode, then refresh.",
    error: error ?? "Couldn't load the OpenCode models.",
  };

  return (
    <div className="provider-card" data-provider="opencode">
      <div className="agent-provider">
        <span className="agent-provider__logo"><img src={logo} alt="" /></span>
        <div className="settings-row__text">
          <span className="settings-row__title">OpenCode</span>
          <span className="settings-row__desc" role="status">
            {desktop ? descriptions[status] : "Connect from the Ferrite desktop app."}
          </span>
        </div>
        <div className="agent-provider__actions">
          {desktop && (status === "missing" || status === "noModels" || connected) ? (
            <button
              className="provider-link agent-provider__link"
              type="button"
              onClick={() => void openExternalUrl(status === "missing"
                ? "https://opencode.ai/docs/#install"
                : "https://opencode.ai/docs/providers/")}
            >
              {status === "missing" ? "Get OpenCode CLI" : "Account setup"}
            </button>
          ) : null}
          <button
            type="button"
            className="settings-btn settings-btn--accent"
            disabled={!desktop || status === "checking"}
            onClick={() => void refreshOpenCodeConnection(workspacePath)}
          >
            {connected || status === "noModels" ? "Refresh models" : "Connect OpenCode"}
          </button>
          {connected ? (
            <button className="settings-btn settings-btn--muted" type="button" onClick={disconnectOpenCode}>
              Disconnect
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
