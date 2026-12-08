import { useEffect, useState, type ReactNode } from "react";
import {
  LANGUAGE_OPTIONS,
  REGION_OPTIONS,
  TOOL_ROUND_LIMIT_OPTIONS,
  loadGeneralSettings,
  saveGeneralSettings,
  type GeneralSettings,
} from "./settingsGeneral";
import { SettingsSelect } from "./SettingsSelect";
import { SettingsToggle } from "./SettingsToggle";

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-row">
      <div className="settings-row__text">
        <span className="settings-row__title">{title}</span>
        {description ? (
          <span className="settings-row__desc">{description}</span>
        ) : null}
      </div>
      <div className="settings-row__control">{children}</div>
    </div>
  );
}

export function SettingsGeneralPanel() {
  const [settings, setSettings] = useState<GeneralSettings>(() =>
    loadGeneralSettings(),
  );

  useEffect(() => {
    saveGeneralSettings(settings);
  }, [settings]);

  const patch = (partial: Partial<GeneralSettings>) =>
    setSettings((s) => ({ ...s, ...partial }));

  return (
    <div className="settings-form">
      <section className="settings-section">
        <h3 className="settings-section__label">Language & region</h3>
        <SettingRow title="Language" description="UI and assistant replies.">
          <SettingsSelect
            ariaLabel="Language"
            value={settings.language}
            options={LANGUAGE_OPTIONS}
            onChange={(language) => patch({ language })}
          />
        </SettingRow>
        <SettingRow title="Region" description="Used for time and date formats.">
          <SettingsSelect
            ariaLabel="Region"
            value={settings.region}
            options={REGION_OPTIONS}
            onChange={(region) => patch({ region })}
          />
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3 className="settings-section__label">Assistant</h3>
        <SettingRow
          title="Tool round cap"
          description="Max model ↔ tool cycles per message before the turn stops."
        >
          <SettingsSelect
            ariaLabel="Tool round cap"
            value={settings.maxToolRounds}
            options={TOOL_ROUND_LIMIT_OPTIONS}
            onChange={(maxToolRounds) => patch({ maxToolRounds })}
          />
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3 className="settings-section__label">Composer</h3>
        <SettingRow
          title="Enter to send"
          description="Shift+Enter inserts a new line."
        >
          <SettingsToggle
            label="Enter to send"
            checked={settings.enterToSend}
            onChange={(enterToSend) => patch({ enterToSend })}
          />
        </SettingRow>
        <SettingRow title="Spellcheck" description="Highlight typos while typing.">
          <SettingsToggle
            label="Spellcheck"
            checked={settings.spellcheck}
            onChange={(spellcheck) => patch({ spellcheck })}
          />
        </SettingRow>
      </section>

      <section className="settings-section">
        <h3 className="settings-section__label">Application</h3>
        <SettingRow
          title="Open at login"
          description="Start Ferrite when you sign in."
        >
          <SettingsToggle
            label="Open at login"
            checked={settings.launchAtLogin}
            onChange={(launchAtLogin) => patch({ launchAtLogin })}
          />
        </SettingRow>
        <SettingRow
          title="Check for updates"
          description="Notify when a new version is available."
        >
          <SettingsToggle
            label="Check for updates"
            checked={settings.checkUpdates}
            onChange={(checkUpdates) => patch({ checkUpdates })}
          />
        </SettingRow>
      </section>
    </div>
  );
}