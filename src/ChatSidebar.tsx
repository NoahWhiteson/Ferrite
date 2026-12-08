import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import type { Chat } from "./chatStore";
import type { Project } from "./chatWorkspace";
import { SidebarProjectBlock } from "./SidebarProjectBlock";

type Props = {
  onNewChat: () => void;
  projects: Project[];
  chats: Chat[];
  expandedProjectIds: Set<string>;
  showArchivedChats: boolean;
  onToggleArchived: () => void;
  onToggleProjectExpand: (projectId: string) => void;
  onNewProject: () => void;
  onEditProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  renderChatRow: (chat: Chat, nested: boolean) => ReactNode;
};

export function ChatSidebar({
  onNewChat,
  projects,
  chats,
  expandedProjectIds,
  showArchivedChats,
  onToggleArchived,
  onToggleProjectExpand,
  onNewProject,
  onEditProject,
  onDeleteProject,
  renderChatRow,
}: Props) {
  const loose = chats.filter((c) => !c.projectId && !c.archived);
  const archived = chats.filter((c) => c.archived);

  return (
    <aside className="chat-sidebar" aria-label="Chats">
      <header className="chat-sidebar__head">
        <p className="chat-sidebar__title">Ferrite</p>
      </header>
      <button
        type="button"
        className="chat-sidebar__new-chat"
        onClick={onNewChat}
      >
        <HugeiconsIcon icon={Add01Icon} size={18} strokeWidth={2} />
        New chat
      </button>
      <div className="chat-sidebar__scroll">
        <section className="sidebar-section">
          <div className="sidebar-section__head">
            <h2 className="sidebar-label">Projects</h2>
            <button
              type="button"
              className="sidebar-section__action"
              aria-label="New project"
              onClick={onNewProject}
            >
              +
            </button>
          </div>
          {projects.length === 0 ? (
            <p className="sidebar-empty">You have no projects</p>
          ) : (
            projects.map((project) => {
              const projectChats = chats.filter(
                (c) => c.projectId === project.id && !c.archived,
              );
              return (
                <SidebarProjectBlock
                  key={project.id}
                  project={project}
                  projectChats={projectChats}
                  expanded={expandedProjectIds.has(project.id)}
                  searchActive={false}
                  onToggleExpand={() => onToggleProjectExpand(project.id)}
                  onEditProject={() => onEditProject(project.id)}
                  onDeleteProject={() => onDeleteProject(project.id)}
                  renderChatRow={renderChatRow}
                />
              );
            })
          )}
        </section>

        <section className="sidebar-section">
          <h2 className="sidebar-label">Chats</h2>
          {loose.length === 0 ? (
            <p className="sidebar-empty">You have no chats</p>
          ) : (
            <ul className="sidebar-chat-list">
              {loose.map((chat) => (
                <li key={chat.id}>{renderChatRow(chat, false)}</li>
              ))}
            </ul>
          )}
        </section>

        {chats.some((c) => c.archived) ? (
          <section className="sidebar-section">
            <button
              type="button"
              className="sidebar-archived-toggle"
              onClick={onToggleArchived}
              aria-expanded={showArchivedChats}
            >
              Archived ({chats.filter((c) => c.archived).length})
            </button>
            {showArchivedChats ? (
              <ul className="sidebar-chat-list">
                {archived.map((chat) => (
                  <li key={chat.id}>{renderChatRow(chat, false)}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}
      </div>
    </aside>
  );
}