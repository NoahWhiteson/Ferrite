import { useEffect, useState } from "react";
import { APPROVAL_STRICTNESS_META } from "./approvalStrictnessLevels";
import { SettingsApprovalSlider } from "./SettingsApprovalSlider";
import {
  loadSecuritySettings,
  saveSecuritySettings,
  type SecuritySettings,
} from "./settingsSecurity";

export function SettingsSecurityPanel() {
  const [settings, setSettings] = useState<SecuritySettings>(() =>
    loadSecuritySettings(),
  );

  useEffect(() => {
    saveSecuritySettings(settings);
  }, [settings]);

  const strictness = settings.approvalStrictness;

  return (
    <div className="settings-form">
      <section className="settings-section">
        <h3 className="settings-section__label">Assistant approvals</h3>
        <div className="settings-approval">
          <p className="settings-approval__intro">
            Background shell commands use the switch below. Chat rename and
            delete always show an approval card.
          </p>
          <div className="settings-approval-slider__labels">
            <span>Least approvals needed</span>
            <span>Most approvals needed</span>
          </div>
          <SettingsApprovalSlider
            value={strictness}
            meta={APPROVAL_STRICTNESS_META}
            onChange={(approvalStrictness) =>
              setSettings({ approvalStrictness })
            }
            ariaLabel="Command approval strictness"
          />
        </div>
      </section>
    </div>
  );
}