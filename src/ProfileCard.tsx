import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowUp01Icon,
  ChartColumnIcon,
  Settings02Icon,
  UserCircleIcon,
} from "@hugeicons/core-free-icons";
import { DropdownMenu } from "./DropdownMenu";
import type { SettingsTabId } from "./SettingsView";
import { useAccountSettings } from "./useAccountSettings";
import { UserAvatar } from "./UserAvatar";

const MENU_ITEMS = [
  { id: "account", label: "Profile", icon: UserCircleIcon },
  { id: "usage", label: "Usage & limits", icon: ChartColumnIcon },
  { id: "settings", label: "Settings", icon: Settings02Icon },
] as const;

type Props = {
  expanded: boolean;
  onOpenSettings: (tab: SettingsTabId) => void;
};

export function ProfileCard({ expanded, onOpenSettings }: Props) {
  const account = useAccountSettings();

  return (
    <>
    <DropdownMenu
      className={`profile-card-wrap${expanded ? "" : " profile-card-wrap--collapsed"}`}
      menuClassName={`profile-dropdown-menu${expanded ? "" : " profile-dropdown-menu--rail"}`}
      menuAriaLabel="Profile"
      placement={expanded ? "top" : "right"}
      align="start"
      portal={!expanded}
      trigger={({ open: isOpen, toggle, menuId }) => (
        <button
          type="button"
          className={`profile-card${expanded ? "" : " profile-card--collapsed"}`}
          aria-label={account.displayName}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-controls={menuId}
          onClick={toggle}
        >
          <UserAvatar
            name={account.displayName}
            avatarDataUrl={account.avatarDataUrl}
          />
          {expanded ? (
            <>
              <span className="sidebar-profile-name">{account.displayName}</span>
              <span
                className={`profile-card-chevron${isOpen ? " profile-card-chevron--open" : ""}`}
                aria-hidden
              >
                <HugeiconsIcon icon={ArrowUp01Icon} size={14} strokeWidth={2} />
              </span>
            </>
          ) : null}
        </button>
      )}
    >
      {MENU_ITEMS.map((item) => (
        <li key={item.id} role="none">
          <button
            type="button"
            role="menuitem"
            className="dropdown-menu-item"
            onClick={() => {
              if (item.id === "account") onOpenSettings("account");
              if (item.id === "settings") onOpenSettings("general");
              if (item.id === "usage") onOpenSettings("usage");
            }}
          >
            <HugeiconsIcon icon={item.icon} size={16} strokeWidth={2} />
            {item.label}
          </button>
        </li>
      ))}
    </DropdownMenu>

    </>
  );
}