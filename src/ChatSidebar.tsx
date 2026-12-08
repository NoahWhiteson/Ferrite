import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
import type { Chat } from "./chatStore";
type Props = {
  onNewChat: () => void;
  chats: Chat[];
  showArchivedChats: boolean;
  onToggleArchived: () => void;
  renderChatRow: (chat: Chat, nested: boolean) => ReactNode;
};

export function ChatSidebar({
  onNewChat,
  chats,
  showArchivedChats,
  onToggleArchived,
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