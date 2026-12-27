import React from "react";
import { LogOut, MessageSquare, Plus, X } from "lucide-react";
import { Brand } from "../components/Brand.jsx";

export function SidebarPanel({
  account, chats, activeId, homeHref, onNewChat, onSelectChat, onSignOut, onClose,
}) {
  const initial = (account?.email || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="sidebar-panel">
      <div className="sidebar-top">
        <Brand href={homeHref} />
        {onClose && (
          <button type="button" className="icon-button sidebar-close" aria-label="Close chat history" onClick={onClose}>
            <X size={19} aria-hidden="true" />
          </button>
        )}
      </div>

      <button type="button" className="new-chat" onClick={onNewChat}>
        <span className="new-chat-icon"><Plus size={18} aria-hidden="true" /></span>
        New chat
      </button>

      <nav className="chat-recents" aria-label="Recent chats">
        <p className="sidebar-label">Recent</p>
        {chats.length === 0 ? (
          <p className="sidebar-empty">Your chats will show up here.</p>
        ) : (
          <ul>
            {chats.map((chat) => (
              <li key={chat.id}>
                <button
                  type="button"
                  className="recent-item"
                  aria-current={chat.id === activeId ? "page" : undefined}
                  onClick={() => onSelectChat(chat.id)}
                  title={chat.title}
                >
                  <MessageSquare size={16} aria-hidden="true" />
                  <span>{chat.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <div className="sidebar-account">
        <span className="account-avatar" aria-hidden="true">{initial}</span>
        <span className="account-copy">
          <strong>Signed in</strong>
          <small title={account?.email}>{account?.email || "Twiggy Genie account"}</small>
        </span>
        <button type="button" className="icon-button" onClick={onSignOut} aria-label="Sign out" title="Sign out">
          <LogOut size={17} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
