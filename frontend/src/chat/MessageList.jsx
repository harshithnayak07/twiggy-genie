import React from "react";
import {
  AlertCircle, Flame, Leaf, RotateCcw, ShieldCheck, ShoppingBag, Sparkle, Square, UtensilsCrossed,
} from "lucide-react";
import { ApprovalCard, MenuCards, OrderCard, RestaurantCards, preferenceLabels } from "./ChatCards.jsx";
import { RichText } from "./RichText.jsx";
import { ToolTrace } from "./ToolTrace.jsx";
import { dietText } from "./format.js";
import { latestQuote, turnCards } from "./model.js";

export function ChatEmptyState({ profile, onSuggestion }) {
  const preferences = preferenceLabels(profile);
  const place = profile?.city ? ` in ${profile.city}` : "";
  const suggestions = [
    { text: "Find me a masala dosa under ₹300.", icon: UtensilsCrossed },
    { text: `Find a ${dietText(profile?.diet)} dinner${place} under ₹400.`, icon: Leaf },
    { text: "Something spicy for dinner tonight.", icon: Flame },
    { text: "What's in my cart?", icon: ShoppingBag },
  ];

  return (
    <section className="chat-empty" aria-labelledby="chat-empty-title">
      <span className="empty-mark" aria-hidden="true"><Sparkle size={20} fill="currentColor" /></span>
      <h2 id="chat-empty-title">What are you <em>craving?</em></h2>
      <p>Tell Genie what you want to eat. You’ll review the total before any order is placed.</p>
      <div className="suggestion-grid">
        {suggestions.map(({ text, icon: Icon }) => (
          <button key={text} type="button" className="suggestion-card" onClick={() => onSuggestion(text)}>
            <span className="suggestion-icon"><Icon size={17} aria-hidden="true" /></span>
            <span>{text}</span>
          </button>
        ))}
      </div>
      {preferences.length > 0 && (
        <p className="pref-line">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>Using your saved preferences:</span>
          <span className="pref-values">{preferences.join(" · ")}</span>
        </p>
      )}
    </section>
  );
}

export function ChatLoading() {
  return (
    <div className="chat-state" role="status">
      <ChatLoadingMark />
      <p>Opening your chat…</p>
    </div>
  );
}

function ChatLoadingMark() {
  return <span className="chat-state-mark" aria-hidden="true"><Sparkle size={19} fill="currentColor" /></span>;
}

export function ChatLoadError({ message, onRetry, onNewChat }) {
  return (
    <div className="chat-state" role="alert">
      <span className="chat-state-mark is-error" aria-hidden="true"><AlertCircle size={20} /></span>
      <p><strong>Couldn’t open this chat.</strong></p>
      <p>{message || "Check your connection and try again."}</p>
      <div className="chat-state-actions">
        <button type="button" className="button button-dark" onClick={onRetry}>Try again</button>
        <button type="button" className="text-button" onClick={onNewChat}>Start a new chat</button>
      </div>
    </div>
  );
}

export function Conversation({
  messages, streaming, catalog, approval, onQuickPrompt, onRetry, onApprove,
}) {
  return (
    <div className="messages" role="log" aria-live="polite" aria-relevant="additions" aria-busy={streaming}>
      {messages.map((message) => {
        if (message.role === "user") {
          return (
            <div key={message.id} className="msg msg-user">
              <p className="user-bubble">{message.text}</p>
            </div>
          );
        }

        const isStreaming = message.status === "streaming";
        const cards = message.status === "done" ? turnCards(message.tools) : null;
        const activeApproval = approval && approval.messageId === message.id ? approval : null;

        return (
          <article key={message.id} className="msg msg-assistant" aria-label="Genie">
            <span className="genie-avatar" aria-hidden="true"><Sparkle size={15} fill="currentColor" /></span>
            <div className="msg-body">
              {message.tools.length > 0 && <ToolTrace tools={message.tools} streaming={isStreaming} />}

              {isStreaming && message.tools.length === 0 && (
                <div className="thinking-row" role="status">
                  <span>Thinking</span>
                  <span className="working-dots" aria-hidden="true"><span /><span /><span /></span>
                </div>
              )}

              {message.status === "error" ? (
                <div className="turn-error" role="alert">
                  <AlertCircle size={17} aria-hidden="true" />
                  <div>
                    <p>{message.error || "Genie couldn’t finish this turn."}</p>
                    {message.retryText && onRetry && (
                      <button type="button" className="retry-button" disabled={streaming} onClick={() => onRetry(message)}>
                        <RotateCcw size={14} aria-hidden="true" /> Try again
                      </button>
                    )}
                  </div>
                </div>
              ) : message.text ? (
                <div className="assistant-text"><RichText text={message.text} /></div>
              ) : null}

              {message.status === "stopped" && (
                <p className="turn-stopped"><Square size={10} fill="currentColor" aria-hidden="true" /> Stopped</p>
              )}

              {cards && cards.restaurants.length > 0 && (
                <RestaurantCards restaurants={cards.restaurants} onPrompt={onQuickPrompt} disabled={streaming} />
              )}
              {cards && cards.menu && (
                <MenuCards menu={cards.menu} onPrompt={onQuickPrompt} disabled={streaming} />
              )}
              {activeApproval && (
                <ApprovalCard approval={activeApproval} quote={latestQuote(message.tools)} catalog={catalog} onApprove={onApprove} busy={streaming} />
              )}
              {cards && cards.order && (
                <OrderCard kind={cards.order.tool} order={cards.order.order} catalog={catalog} />
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
