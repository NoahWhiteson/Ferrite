import { useEffect, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ImageAdd01Icon } from "@hugeicons/core-free-icons";
import {
  getAccountSettingsSnapshot,
  loadAccountSettings,
  readAvatarFile,
  saveAccountSettings,
  type AccountSettings,
} from "./settingsAccount";
import { UserAvatar } from "./UserAvatar";

function Field({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <label className="settings-field">
      <span className="settings-field__label">{label}</span>
      {description ? (
        <span className="settings-field__desc">{description}</span>
      ) : null}
      {children}
    </label>
  );
}

export function SettingsAccountPanel() {
  const [settings, setSettings] = useState<AccountSettings>(() =>
    loadAccountSettings(),
  );
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const cached = getAccountSettingsSnapshot();
    const same =
      cached.displayName === settings.displayName &&
      cached.username === settings.username &&
      cached.email === settings.email &&
      cached.avatarDataUrl === settings.avatarDataUrl;
    if (!same) saveAccountSettings(settings);
  }, [settings]);

  const patch = (partial: Partial<AccountSettings>) =>
    setSettings((s) => ({ ...s, ...partial }));

  const onPickAvatar = async (file: File | undefined) => {
    if (!file) return;
    const dataUrl = await readAvatarFile(file);
    if (dataUrl) patch({ avatarDataUrl: dataUrl });
  };

  return (
    <div className="settings-form">
      <div className="account-profile">
        <UserAvatar
          size="lg"
          name={settings.displayName}
          avatarDataUrl={settings.avatarDataUrl}
        />
        <div className="account-profile__meta">
          <span className="account-profile__name">{settings.displayName}</span>
          <span className="account-profile__sub">
            @{settings.username || "username"}
          </span>
        </div>
        <div className="account-profile__actions">
          <button
            type="button"
            className="settings-btn"
            onClick={() => fileRef.current?.click()}
          >
            <HugeiconsIcon icon={ImageAdd01Icon} size={16} strokeWidth={2} />
            Change photo
          </button>
          <button
            type="button"
            className="settings-btn settings-btn--muted"
            disabled={!settings.avatarDataUrl}
            onClick={() => patch({ avatarDataUrl: null })}
          >
            Remove
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="settings-file-input"
            onChange={(e) => {
              void onPickAvatar(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <section className="settings-section">
        <h3 className="settings-section__label">Profile</h3>
        <div className="settings-fields">
          <Field label="Display name">
            <input
              className="settings-input"
              type="text"
              value={settings.displayName}
              onChange={(e) => patch({ displayName: e.target.value })}
              autoComplete="name"
            />
          </Field>
          <Field label="Username" description="Used in sharing and mentions.">
            <div className="settings-input-wrap">
              <span className="settings-input-prefix" aria-hidden>
                @
              </span>
              <input
                className="settings-input settings-input--prefixed"
                type="text"
                value={settings.username}
                onChange={(e) =>
                  patch({
                    username: e.target.value.replace(/^@+|\s+/g, "").toLowerCase(),
                  })
                }
                autoComplete="username"
                spellCheck={false}
              />
            </div>
          </Field>
          <Field label="Email">
            <input
              className="settings-input"
              type="email"
              value={settings.email}
              onChange={(e) => patch({ email: e.target.value })}
              autoComplete="email"
            />
          </Field>
        </div>
      </section>

      <section className="settings-section">
        <h3 className="settings-section__label">Plan</h3>
        <div className="settings-row">
          <div className="settings-row__text">
            <span className="settings-row__title">Ferrite Free</span>
            <span className="settings-row__desc">
              Upgrade for higher limits and priority models.
            </span>
          </div>
          <div className="settings-row__control">
            <button type="button" className="settings-btn settings-btn--accent">
              Upgrade
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}