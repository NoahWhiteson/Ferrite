import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import type { Chat } from "./chatStore";
import type { Project } from "./chatWorkspace";
import { SidebarProjectBlock } from "./SidebarProjectBlock";

type Props = {
  projects: Project[];
  chats: Chat[];
  expandedProjectIds: Set<string>;
  onToggleProjectExpand: (projectId: string) => void;
  onNewProject: () => void;
  onEditProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  renderChatRow: (chat: Chat, nested: boolean) => ReactNode;
};

export function ProjectsSidebar({
  projects,
  chats,
  expandedProjectIds,
  onToggleProjectExpand,
  onNewProject,
  onEditProject,
  onDeleteProject,
  renderChatRow,
}: Props) {
  return (
    <aside className="chat-sidebar" aria-label="Projects">
      <header className="chat-sidebar__head">
        <p className="chat-sidebar__title">Projects</p>
      </header>
      <button
        type="button"
        className="chat-sidebar__new-chat"
        onClick={onNewProject}
      >
        <HugeiconsIcon icon={Add01Icon} size={18} strokeWidth={2} />
        New project
      </button>
      <div className="chat-sidebar__scroll">
        <section className="sidebar-section">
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
      </div>
    </aside>
  );
}