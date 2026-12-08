import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, MoreHorizontalCircle01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import type { Chat } from "./chatStore";
import type { Project } from "./chatWorkspace";
import { DropdownMenu } from "./DropdownMenu";

type Props = {
  project: Project;
  projectChats: Chat[];
  expanded: boolean;
  searchActive: boolean;
  onToggleExpand: () => void;
  onEditProject: () => void;
  onDeleteProject: () => void;
  renderChatRow: (chat: Chat, nested: boolean) => ReactNode;
};

const PROJECT_CHAT_PREVIEW = 3;

export function SidebarProjectBlock({
  project,
  projectChats,
  expanded,
  searchActive,
  onToggleExpand,
  onEditProject,
  onDeleteProject,
  renderChatRow,
}: Props) {
  const showAll =
    expanded || searchActive || projectChats.length <= PROJECT_CHAT_PREVIEW;
  const visible = showAll
    ? projectChats
    : projectChats.slice(0, PROJECT_CHAT_PREVIEW);

  return (
    <div className="sidebar-project">
      <div className="sidebar-project__head">
        {project.logoDataUrl ? (
          <img className="sidebar-project__logo" src={project.logoDataUrl} alt="" />
        ) : (
          <span className="sidebar-project__mark" aria-hidden>
            {project.name.trim()[0]?.toUpperCase() ?? "P"}
          </span>
        )}
        <h3 className="sidebar-project__name">{project.name}</h3>
        <DropdownMenu
          className="sidebar-project__menu"
          menuAriaLabel={`Project actions: ${project.name}`}
          placement="bottom"
          align="end"
          portal
          trigger={({ toggle, open, menuId }) => (
            <button
              type="button"
              className={`sidebar-project__menu-btn${open ? " sidebar-project__menu-btn--open" : ""}`}
              aria-label={`Project actions: ${project.name}`}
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
            <button
              type="button"
              role="menuitem"
              className="dropdown-menu-item"
              onClick={onEditProject}
            >
              <HugeiconsIcon icon={Edit02Icon} size={16} strokeWidth={2} />
              Edit project
            </button>
          </li>
          <li role="none" className="dropdown-menu-divider" aria-hidden />
          <li role="none">
            <button
              type="button"
              role="menuitem"
              className="dropdown-menu-item dropdown-menu-item--danger"
              onClick={onDeleteProject}
            >
              <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={2} />
              Delete project
            </button>
          </li>
        </DropdownMenu>
      </div>
      {projectChats.length === 0 ? (
        <p className="sidebar-empty sidebar-empty--nested">No chats</p>
      ) : (
        <>
          <ul className="sidebar-chat-list sidebar-chat-list--project">
            {visible.map((chat) => (
              <li key={chat.id} className="sidebar-project-chat">
                {renderChatRow(chat, true)}
              </li>
            ))}
          </ul>
          {!showAll ? (
            <button
              type="button"
              className="sidebar-project__more"
              onClick={onToggleExpand}
            >
              View more ({projectChats.length} chats)
            </button>
          ) : expanded && projectChats.length > PROJECT_CHAT_PREVIEW ? (
            <button
              type="button"
              className="sidebar-project__more"
              onClick={onToggleExpand}
            >
              Show less
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}