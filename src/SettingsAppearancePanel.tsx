import { useEffect, useState } from "react";
import { BackdropArtwork } from "./ChatBackdrop";
import { CHAT_BACKDROPS } from "./chatBackdrops";
import {
  getAppearanceSnapshot,
  loadAppearanceSettings,
  saveAppearanceSettings,
  type AppearanceSettings,
  type ThemeMode,
} from "./settingsAppearance";
import { SettingsToggle } from "./SettingsToggle";

export function SettingsAppearancePanel() {
  const [settings, setSettings] = useState<AppearanceSettings>(() =>
    loadAppearanceSettings(),
  );

  useEffect(() => {
    const cached = getAppearanceSnapshot();
    const same =
      cached.theme === settings.theme &&
      cached.backdropEnabled === settings.backdropEnabled &&
      cached.backdropId === settings.backdropId;
    if (!same) saveAppearanceSettings(settings);
  }, [settings]);

  const patch = (partial: Partial<AppearanceSettings>) =>
    setSettings((s) => ({ ...s, ...partial }));

  return (
    <div className="settings-form">
      <section className="settings-section">
        <h3 className="settings-section__label">Theme</h3>
        <div className="appearance-theme" role="radiogroup" aria-label="Theme">
          {(
            [
              { id: "dark" as ThemeMode, label: "Dark" },
              { id: "light" as ThemeMode, label: "Light" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={settings.theme === opt.id}
              className={`appearance-theme__option${settings.theme === opt.id ? " appearance-theme__option--active" : ""}`}
              onClick={() => patch({ theme: opt.id })}
            >
              <span
                className={`appearance-theme__swatch appearance-theme__swatch--${opt.id}`}
                aria-hidden
              />
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section">
        <div className="settings-row">
          <div className="settings-row__text">
            <span className="settings-row__title">Chat backdrop</span>
            <span className="settings-row__desc">
              Faded ASCII art behind the composer on the home screen.
            </span>
          </div>
          <div className="settings-row__control">
            <SettingsToggle
              label="Chat backdrop"
              checked={settings.backdropEnabled}
              onChange={(backdropEnabled) => patch({ backdropEnabled })}
            />
          </div>
        </div>

        <div
          className={`appearance-backdrops${settings.backdropEnabled ? "" : " appearance-backdrops--disabled"}`}
          role="radiogroup"
          aria-label="Backdrop scene"
          aria-disabled={!settings.backdropEnabled}
        >
          {CHAT_BACKDROPS.map((backdrop) => (
            <button
              key={backdrop.id}
              type="button"
              role="radio"
              aria-checked={settings.backdropId === backdrop.id}
              disabled={!settings.backdropEnabled}
              className={`appearance-backdrop-card${settings.backdropId === backdrop.id ? " appearance-backdrop-card--active" : ""}`}
              onClick={() => patch({ backdropId: backdrop.id })}
            >
              <div
                className="appearance-backdrop-card__preview"
                data-backdrop={backdrop.id}
              >
                <BackdropArtwork backdrop={backdrop} />
              </div>
              <span className="appearance-backdrop-card__title">
                {backdrop.label}
              </span>
              <span className="appearance-backdrop-card__desc">
                {backdrop.description}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
