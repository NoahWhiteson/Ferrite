import { useEffect, useState } from "react";
import {
  detectClaudeCode,
  linkAnthropicFromClaudeCode,
  type ClaudeCodeDetect,
} from "./claudeCode";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Link04Icon,
  SquareUnlock01Icon,
} from "@hugeicons/core-free-icons";
import { ModelIcon } from "./ModelIcon";
import { importCodexCliAuth, detectCodexCliAuth } from "./codexCliImport";
import { prefetchCodexModelCatalog } from "./codexModels";
import { prefetchCodexUsage } from "./codexUsageCache";
import {
  beginOpenAiDeviceAuth,
  finishOpenAiDeviceAuth,
  openDeviceVerificationUrl,
  type DeviceAuthBegin,
} from "./openaiDeviceAuth";
import {
  connectOpenAiChatGptOAuth,
  disconnectOpenAiOAuth,
} from "./openaiOAuth";
import {
  isProviderReady,
  openExternalUrl,
  patchProviderAccount,
  providerStatusLabel,
  type ProviderAccount,
  type ProviderConfig,
  type ProviderConnectionMode,
  type ProviderId,
} from "./modelProviders";

type Props = {
  config: ProviderConfig;
  account: ProviderAccount;
};

export function ProviderConnectCard({ config, account }: Props) {
  const [draftKey, setDraftKey] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [openAiDevice, setOpenAiDevice] = useState<DeviceAuthBegin | null>(null);
  const [codexCliOnDisk, setCodexCliOnDisk] = useState(false);
  const [claudeDetect, setClaudeDetect] = useState<ClaudeCodeDetect | null>(null);

  useEffect(() => {
    if (config.id !== "anthropic") return;
    void detectClaudeCode().then(setClaudeDetect);
  }, [config.id]);

  useEffect(() => {
    if (config.id !== "openai") return;
    void detectCodexCliAuth().then(setCodexCliOnDisk);
  }, [config.id]);

  const ready = isProviderReady(config.id);
  const status = providerStatusLabel(config.id);

  const setMode = (mode: ProviderConnectionMode) => {
    if (!config.supportsSubscription && mode === "subscription") return;
    patchProviderAccount(config.id, {
      mode,
      subscriptionStatus:
        mode === "subscription" ? account.subscriptionStatus : "disconnected",
    });
  };

  const startSubscription = async () => {
    patchProviderAccount(config.id, { subscriptionStatus: "pending" });
    await openExternalUrl(config.subscriptionUrl);
  };

  const confirmSubscription = () => {
    patchProviderAccount(config.id, {
      subscriptionStatus: "connected",
      linkedLabel: "Browser session",
    });
  };

  const disconnectSubscription = () => {
    if (config.id === "openai") {
      disconnectOpenAiOAuth();
      return;
    }
    patchProviderAccount(config.id, {
      subscriptionStatus: "disconnected",
      linkedLabel: "",
      oauth: null,
      oauthSource: null,
    });
  };

  const linkClaudeCode = async () => {
    setOauthError(null);
    setOauthBusy(true);
    try {
      await linkAnthropicFromClaudeCode();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not import Claude Code login";
      setOauthError(msg);
    } finally {
      setOauthBusy(false);
    }
  };

  const startOpenAiOAuth = async () => {
    setOauthError(null);
    setOpenAiDevice(null);
    setOauthBusy(true);
    try {
      await connectOpenAiChatGptOAuth();
      void prefetchCodexUsage();
      void prefetchCodexModelCatalog();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "OAuth failed";
      setOauthError(msg);
      patchProviderAccount("openai", { subscriptionStatus: "disconnected" });
    } finally {
      setOauthBusy(false);
    }
  };

  const startOpenAiDevice = async () => {
    setOauthError(null);
    setOauthBusy(true);
    try {
      const begin = await beginOpenAiDeviceAuth();
      setOpenAiDevice(begin);
      patchProviderAccount("openai", { subscriptionStatus: "pending" });
      await openDeviceVerificationUrl(begin.verifyUrl);
      await finishOpenAiDeviceAuth(begin.deviceAuthId, begin.userCode);
      setOpenAiDevice(null);
      void prefetchCodexUsage();
      void prefetchCodexModelCatalog();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Device sign-in failed";
      setOauthError(msg);
      patchProviderAccount("openai", { subscriptionStatus: "disconnected" });
      setOpenAiDevice(null);
    } finally {
      setOauthBusy(false);
    }
  };

  const importCodexFromDisk = async () => {
    setOauthError(null);
    setOauthBusy(true);
    try {
      await importCodexCliAuth();
      void prefetchCodexUsage();
      void prefetchCodexModelCatalog();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Import failed";
      setOauthError(msg);
    } finally {
      setOauthBusy(false);
    }
  };

  const saveApiKey = () => {
    const key = draftKey.trim();
    patchProviderAccount(config.id, { apiKey: key });
    setDraftKey("");
    setEditingKey(false);
  };

  const clearApiKey = () => {
    patchProviderAccount(config.id, { apiKey: "" });
    setDraftKey("");
    setEditingKey(true);
  };

  const maskedKey =
    account.apiKey.length > 0
      ? `${account.apiKey.slice(0, 7)}${"•".repeat(12)}`
      : "";

  return (
    <div
      className={`provider-card${ready ? " provider-card--ready" : ""}`}
      data-provider={config.id}
    >
      <div className="provider-card__head">
        <div className="provider-card__brand">
          <ModelIcon provider={config.id as ProviderId} />
          <div>
            <span className="provider-card__name">{config.name}</span>
            <span className="provider-card__subtitle">{config.subtitle}</span>
          </div>
        </div>
        <span
          className={`provider-card__badge${ready ? " provider-card__badge--on" : ""}`}
        >
          {status}
        </span>
      </div>

      {config.supportsSubscription ? (
        <div className="provider-mode" role="tablist" aria-label={`${config.name} connection`}>
          <button
            type="button"
            role="tab"
            className={`provider-mode__btn${account.mode === "subscription" ? " provider-mode__btn--active" : ""}`}
            aria-selected={account.mode === "subscription"}
            onClick={() => setMode("subscription")}
          >
            Subscription
          </button>
          <button
            type="button"
            role="tab"
            className={`provider-mode__btn${account.mode === "api" ? " provider-mode__btn--active" : ""}`}
            aria-selected={account.mode === "api"}
            onClick={() => setMode("api")}
          >
            API key
          </button>
        </div>
      ) : (
        <p className="provider-card__note">DeepSeek uses API billing only.</p>
      )}

      {account.mode === "subscription" && config.supportsSubscription ? (
        <div className="provider-card__body">
          <p className="provider-card__help">{config.subscriptionHelp}</p>
          {config.id === "anthropic" && claudeDetect ? (
            <p className="provider-claude-detect">
              {claudeDetect.installed ? (
                <>
                  Claude Code detected
                  {claudeDetect.binaryPath ? (
                    <>
                      {" "}
                      at <code>{claudeDetect.binaryPath}</code>
                    </>
                  ) : null}
                  {claudeDetect.version ? ` (${claudeDetect.version})` : ""}
                  {claudeDetect.credentialsAvailable
                    ? claudeDetect.subscriptionType
                      ? ` · ${claudeDetect.subscriptionType} session on disk`
                      : " · signed-in session on disk"
                    : " · not signed in — run `claude` once"}
                </>
              ) : (
                <>Claude Code not installed (~/.local/bin/claude)</>
              )}
            </p>
          ) : null}
          <div className="provider-card__actions">
            {config.id === "openai" ? (
              ready && account.mode === "subscription" ? (
                <button
                  type="button"
                  className="settings-btn settings-btn--muted"
                  onClick={disconnectSubscription}
                >
                  Disconnect
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="settings-btn settings-btn--accent"
                    disabled={oauthBusy}
                    onClick={() => void startOpenAiOAuth()}
                  >
                    <HugeiconsIcon icon={Link04Icon} size={16} strokeWidth={2} />
                    {oauthBusy && !openAiDevice ? "Signing in…" : "Sign in with ChatGPT"}
                  </button>
                  <button
                    type="button"
                    className="settings-btn settings-btn--muted"
                    disabled={oauthBusy}
                    onClick={() => void startOpenAiDevice()}
                  >
                    {oauthBusy && openAiDevice ? "Waiting for approval…" : "Use device code"}
                  </button>
                  {codexCliOnDisk ? (
                    <button
                      type="button"
                      className="settings-btn settings-btn--muted"
                      disabled={oauthBusy}
                      onClick={() => void importCodexFromDisk()}
                    >
                      Import Codex CLI session
                    </button>
                  ) : null}
                  {openAiDevice ? (
                    <p className="provider-device-code">
                      Enter code{" "}
                      <code>{openAiDevice.userCode}</code> at{" "}
                      <button
                        type="button"
                        className="provider-link"
                        onClick={() =>
                          void openDeviceVerificationUrl(openAiDevice.verifyUrl)
                        }
                      >
                        auth.openai.com/codex/device
                      </button>
                    </p>
                  ) : null}
                </>
              )
            ) : config.id === "anthropic" ? (
              ready && account.mode === "subscription" ? (
                <button
                  type="button"
                  className="settings-btn settings-btn--muted"
                  onClick={disconnectSubscription}
                >
                  Disconnect
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="settings-btn settings-btn--accent"
                    disabled={
                      oauthBusy || !claudeDetect?.credentialsAvailable
                    }
                    onClick={() => void linkClaudeCode()}
                  >
                    <HugeiconsIcon icon={Link04Icon} size={16} strokeWidth={2} />
                    {oauthBusy ? "Importing…" : "Use Claude Code login"}
                  </button>
                  <button
                    type="button"
                    className="settings-btn settings-btn--muted"
                    onClick={() => void openExternalUrl(config.subscriptionUrl)}
                  >
                    Open claude.ai
                  </button>
                </>
              )
            ) : account.subscriptionStatus !== "connected" ? (
              <>
                <button
                  type="button"
                  className="settings-btn settings-btn--accent"
                  onClick={() => void startSubscription()}
                >
                  <HugeiconsIcon icon={Link04Icon} size={16} strokeWidth={2} />
                  Connect
                </button>
                {account.subscriptionStatus === "pending" ? (
                  <button
                    type="button"
                    className="settings-btn"
                    onClick={confirmSubscription}
                  >
                    I signed in
                  </button>
                ) : null}
              </>
            ) : (
              <button
                type="button"
                className="settings-btn settings-btn--muted"
                onClick={disconnectSubscription}
              >
                Disconnect
              </button>
            )}
          </div>
          {oauthError ? (
            <p className="provider-card__error" role="alert">
              {oauthError}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="provider-card__body">
          <p className="provider-card__help">
            API requests are billed to your{" "}
            <button
              type="button"
              className="provider-link"
              onClick={() => void openExternalUrl(config.apiKeyUrl)}
            >
              {config.name} API account
            </button>
            .
          </p>
          {account.apiKey && !editingKey ? (
            <div className="provider-api-saved">
              <span className="provider-api-masked">{maskedKey}</span>
              <button
                type="button"
                className="settings-btn settings-btn--muted"
                onClick={() => setEditingKey(true)}
              >
                Change
              </button>
              <button
                type="button"
                className="settings-btn settings-btn--muted"
                onClick={clearApiKey}
                aria-label="Remove API key"
              >
                <HugeiconsIcon icon={SquareUnlock01Icon} size={16} strokeWidth={2} />
              </button>
            </div>
          ) : (
            <div className="provider-api-form">
              <input
                type="password"
                className="settings-input"
                placeholder="sk-…"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                autoComplete="off"
                aria-label={`${config.name} API key`}
              />
              <button
                type="button"
                className="settings-btn settings-btn--accent"
                disabled={!draftKey.trim()}
                onClick={saveApiKey}
              >
                Save key
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}