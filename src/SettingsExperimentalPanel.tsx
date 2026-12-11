import { useEffect, useState } from "react";
import { JevLogo } from "./JevLogo";
import { JevTokenModal } from "./JevTokenModal";
import {
  formatTokenCount,
  formatUsd,
  getJevSavingsSnapshot,
  subscribeJevSavings,
} from "./jevSavings";
import { clearJevTypesafeToken, hasJevTypesafeToken } from "./jevTokenStore";
import {
  getExperimentalSettingsSnapshot,
  saveExperimentalSettings,
  type ExperimentalSettings,
} from "./settingsExperimental";
import { SettingsToggle } from "./SettingsToggle";

export function SettingsExperimentalPanel() {
  const [settings, setSettings] = useState<ExperimentalSettings>(() =>
    getExperimentalSettingsSnapshot(),
  );
  const [tokenLinked, setTokenLinked] = useState(hasJevTypesafeToken);
  const [tokenModalOpen, setTokenModalOpen] = useState(false);
  const [savings, setSavings] = useState(getJevSavingsSnapshot);

  useEffect(() => {
    const unsub = subscribeJevSavings(() => setSavings(getJevSavingsSnapshot()));
    return () => {
      unsub();
    };
  }, []);

  useEffect(() => {
    saveExperimentalSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (settings.jevEnabled && !hasJevTypesafeToken()) {
      patch({ jevEnabled: false });
    }
  }, []);

  const patch = (partial: Partial<ExperimentalSettings>) =>
    setSettings((s) => ({ ...s, ...partial }));

  const jevReady = settings.jevEnabled && tokenLinked;

  const onJevToggle = (next: boolean) => {
    if (!next) {
      patch({ jevEnabled: false });
      return;
    }
    if (hasJevTypesafeToken()) {
      setTokenLinked(true);
      patch({ jevEnabled: true });
      return;
    }
    setTokenModalOpen(true);
  };

  const disconnectJev = () => {
    clearJevTypesafeToken();
    setTokenLinked(false);
    patch({ jevEnabled: false });
  };

  return (
    <div className="settings-form settings-experimental">
      <JevTokenModal
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        onConnected={() => {
          setTokenLinked(true);
          patch({ jevEnabled: true });
        }}
      />

      <section className="settings-section settings-models-providers">
        <h3 className="settings-section__label">Experimental features</h3>
        <p className="settings-section__hint">
          Preview features may change or break. Not supported for production
          workflows yet.
        </p>

        <div className="provider-cards">
          <div
            className={`provider-card${jevReady ? " provider-card--ready" : ""}`}
            data-feature="jev"
          >
            <div className="provider-card__head">
              <div className="provider-card__brand">
                <span className="provider-feature-logo" aria-hidden>
                  <JevLogo size={24} />
                </span>
                <div>
                  <span className="provider-card__name">
                    Token Optimization Via Jev
                  </span>
                  <span className="provider-card__subtitle">
                    TypeSafe Jev picks the files your message needs
                  </span>
                </div>
              </div>
              <SettingsToggle
                label="Enable Token Optimization Via Jev"
                checked={settings.jevEnabled}
                onChange={onJevToggle}
              />
            </div>

            {tokenLinked ? (
              <div className="provider-card__body">
                <div className="provider-card__actions">
                  <span className="provider-card__badge provider-card__badge--on">
                    TypeSafe connected
                  </span>
                  <button
                    type="button"
                    className="settings-btn settings-btn--muted"
                    onClick={disconnectJev}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {jevReady ? (
            <div className="provider-card provider-card--ready">
              <div className="provider-card__head">
                <div className="provider-card__brand">
                  <div>
                    <span className="provider-card__name">Jev savings</span>
                    <span className="provider-card__subtitle">
                      vs. sending the full workspace each turn
                    </span>
                  </div>
                </div>
                <span className="provider-card__badge provider-card__badge--on">
                  Live
                </span>
              </div>
              <div className="provider-card__body">
                <dl className="jev-savings-stats">
                  <div>
                    <dt>Tokens saved</dt>
                    <dd>{formatTokenCount(savings.tokensSaved)}</dd>
                  </div>
                  <div>
                    <dt>Est. money saved</dt>
                    <dd>{formatUsd(savings.usdSaved)}</dd>
                  </div>
                  <div>
                    <dt>Optimized sends</dt>
                    <dd>{savings.runs}</dd>
                  </div>
                </dl>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}