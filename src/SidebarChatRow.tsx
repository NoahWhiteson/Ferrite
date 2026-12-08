import { HugeiconsIcon } from "@hugeicons/react";
import {
  Archive01Icon,
  Delete02Icon,
  Edit02Icon,
  FolderAddIcon,
  FolderRemoveIcon,
  MoreHorizontalCircle01Icon,
  Unarchive03Icon,
} from "@hugeicons/core-free-icons";
import { DropdownMenu } from "./DropdownMenu";
import type { Project } from "./chatWorkspace";

type Props = {
  title: string;
  active: boolean;
  /** Assistant turn in progress for this chat */
  busy?: boolean;
  projects: Project[];
  archived: boolean;
  inProject: boolean;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
  onToggleArchive: () => void;
  onAssignProject: (projectId: string | null) => void;
  onNewProject: () => void;
  nested?: boolean;
};

export function SidebarChatRow({
  title,
  active,
  busy = false,
  projects,
  archived,
  inProject,
  onSelect,
  onRename,
  onDelete,
  onToggleArchive,
  onAssignProject,
  onNewProject,
  nested = false,
}: Props) {
  return (
    <div className={`sidebar-chat-row${nested ? " sidebar-chat-row--nested" : ""}`}>
      <button
        type="button"
        className={`sidebar-chat-item${active ? " sidebar-chat-item--active" : ""}${nested ? " sidebar-chat-item--nested" : ""}`}
        onClick={onSelect}
      >
        <span className="sidebar-chat-item__label">{title}</span>
        {busy ? (
          <span
            className="sidebar-chat-item__spinner"
            aria-hidden
          />
        ) : null}
        {busy ? <span className="visually-hidden">Running</span> : null}
      </button>
      <DropdownMenu
        className="sidebar-chat-menu-wrap"
        menuAriaLabel={`Chat actions: ${title}`}
        placement="bottom"
        align="end"
        portal
        trigger={({ toggle, open, menuId }) => (
          <button
            type="button"
            className={`sidebar-chat-menu-btn${open ? " sidebar-chat-menu-btn--open" : ""}`}
            aria-label={`Chat actions: ${title}`}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={(e) => {
              e.stopPropagation();
              toggle();
            }}
          >
            <HugeiconsIcon icon={MoreHorizontalCircle01Icon} size={16} strokeWidth={2} />
          </button>
        )}
      >
        <li role="none">
          <button type="button" role="menuitem" className="dropdown-menu-item" onClick={onRename}>
            <HugeiconsIcon icon={Edit02Icon} size={16} strokeWidth={2} />
            Rename
          </button>
        </li>
        <li role="none">
          <button
            type="button"
            role="menuitem"
            className="dropdown-menu-item"
            onClick={onToggleArchive}
          >
            <HugeiconsIcon
              icon={archived ? Unarchive03Icon : Archive01Icon}
              size={16}
              strokeWidth={2}
            />
            {archived ? "Unarchive" : "Archive"}
          </button>
        </li>
        <li role="none">
          <button type="button" role="menuitem" className="dropdown-menu-item" onClick={onNewProject}>
            <HugeiconsIcon icon={FolderAddIcon} size={16} strokeWidth={2} />
            New project…
          </button>
        </li>
        {projects.map((p) => (
          <li key={p.id} role="none">
            <button
              type="button"
              role="menuitem"
              className="dropdown-menu-item dropdown-menu-item--sub"
              onClick={() => onAssignProject(p.id)}
            >
              Move to {p.name}
            </button>
          </li>
        ))}
        {inProject ? (
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className="dropdown-menu-item"
              onClick={() => onAssignProject(null)}
            >
              <HugeiconsIcon icon={FolderRemoveIcon} size={16} strokeWidth={2} />
              Remove from project
            </button>
          </li>
        ) : null}
        <li role="none" className="dropdown-menu-divider" aria-hidden />
        <li role="none">
          <button
            type="button"
            role="menuitem"
            className="dropdown-menu-item dropdown-menu-item--danger"
            onClick={(e) => {
              e.stopPropagation();
              void onDelete();
            }}
          >
            <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={2} />
            Delete
          </button>
        </li>
      </DropdownMenu>
    </div>
  );
}