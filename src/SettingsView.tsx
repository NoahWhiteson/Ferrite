import { useEffect } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AiChipIcon,
  Cancel01Icon,
  ChartColumnIcon,
  LockIcon,
  PaintBrush02Icon,
  ShieldUserIcon,
  SlidersHorizontalIcon,
  UserCircleIcon,
  Rocket01Icon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { SettingsAccountPanel } from "./SettingsAccountPanel";
import { SettingsGeneralPanel } from "./SettingsGeneralPanel";
import { SettingsAppearancePanel } from "./SettingsAppearancePanel";
import { SettingsModelsPanel } from "./SettingsModelsPanel";
import { SettingsPlaceholderPanel } from "./SettingsPlaceholderPanel";
import { SettingsSecurityPanel } from "./SettingsSecurityPanel";
import { SettingsServicesPanel } from "./SettingsServicesPanel";
import { SettingsExperimentalPanel } from "./SettingsExperimentalPanel";
import { UsagePanel } from "./UsagePanel";

export type SettingsTabId =
  | "general"
  | "privacy"
  | "models"
  | "account"
  | "usage"
  | "security"
  | "appearance"
  | "services"
  | "experimental";

type NavItem = {
  id: SettingsTabId;
  label: string;
  icon: typeof SlidersHorizontalIcon;
};

type NavGroup = {
  label: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Preferences",
    items: [
      { id: "general", label: "General", icon: SlidersHorizontalIcon },
      { id: "appearance", label: "Appearance", icon: PaintBrush02Icon },
    ],
  },
  {
    label: "AI",
    items: [
      { id: "models", label: "Models & providers", icon: AiChipIcon },
      {
        id: "services",
        label: "Services & tools",
        icon: Wrench01Icon,
      },
    ],
  },
  {
    label: "Account",
    items: [
      { id: "account", label: "Profile", icon: UserCircleIcon },
      { id: "usage", label: "Usage & limits", icon: ChartColumnIcon },
    ],
  },
  {
    label: "Privacy & security",
    items: [
      { id: "privacy", label: "Privacy", icon: ShieldUserIcon },
      { id: "security", label: "Security", icon: LockIcon },
    ],
  },
  {
    label: "Labs",
    items: [{ id: "experimental", label: "Experimental", icon: Rocket01Icon }],
  },
];

const PAGE_META: Partial<
  Record<SettingsTabId, { title: string; subtitle: string }>
> = {
  general: {
    title: "General",
    subtitle: "Language, shortcuts, and defaults.",
  },
  appearance: {
    title: "Appearance",
    subtitle: "Theme and chat backdrop.",
  },
  models: {
    title: "Models & providers",
    subtitle: "Provider connections, API keys, and model visibility.",
  },
  services: {
    title: "Services & tools",
    subtitle: "API health probes and the full agent tool catalog.",
  },
  account: {
    title: "Profile",
    subtitle: "Your Ferrite identity and plan.",
  },
  usage: {
    title: "Usage & limits",
    subtitle: "ChatGPT plan limits and connected providers.",
  },
  privacy: {
    title: "Privacy",
    subtitle: "Data retention and sharing.",
  },
  security: {
    title: "Security",
    subtitle: "Sessions and sign-in.",
  },
  experimental: {
    title: "Experimental",
    subtitle: "Preview features — may change without notice.",
  },
};

type Props = {
  tab: SettingsTabId;
  workspacePath: string;
  onTabChange: (tab: SettingsTabId) => void;
  onClose: () => void;
};

export function SettingsView({ tab, workspacePath, onTabChange, onClose }: Props) {
  const meta = PAGE_META[tab];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="settings-view">
      <nav className="settings-view__nav" aria-label="Settings">
        <p className="settings-view__nav-title">Settings</p>
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="settings-shell__group">
            <p className="settings-shell__group-label">{group.label}</p>
            <ul className="settings-shell__list">
              {group.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`settings-shell__item${tab === item.id ? " settings-shell__item--active" : ""}`}
                    aria-current={tab === item.id ? "page" : undefined}
                    onClick={() => onTabChange(item.id)}
                  >
                    <HugeiconsIcon icon={item.icon} size={16} strokeWidth={2} />
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="settings-view__main">
        <button
          type="button"
          className="settings-view__close"
          aria-label="Close settings"
          onClick={onClose}
        >
          <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} />
        </button>

        {meta ? (
          <header className="settings-page-head">
            <h1 className="settings-page-title">{meta.title}</h1>
            <p className="settings-page-sub">{meta.subtitle}</p>
          </header>
        ) : null}

        <div
          className="settings-view__panel"
          role="region"
          aria-label={meta?.title ?? "Settings"}
        >
          {tab === "general" ? (
            <SettingsGeneralPanel />
          ) : tab === "account" ? (
            <SettingsAccountPanel />
          ) : tab === "models" ? (
            <SettingsModelsPanel workspacePath={workspacePath} />
          ) : tab === "services" ? (
            <SettingsServicesPanel />
          ) : tab === "appearance" ? (
            <SettingsAppearancePanel />
          ) : tab === "usage" ? (
            <UsagePanel active />
          ) : tab === "privacy" ? (
            <SettingsPlaceholderPanel
              title="Privacy controls"
              description="Retention, telemetry, and export will live here."
            />
          ) : tab === "security" ? (
            <SettingsSecurityPanel />
          ) : tab === "experimental" ? (
            <SettingsExperimentalPanel />
          ) : null}
        </div>
      </div>
    </div>
  );
}
