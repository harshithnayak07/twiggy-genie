import React, { useEffect } from "react";
import { ArrowUp, Square } from "lucide-react";

const MAX_HEIGHT = 168;

export function Composer({ value, onChange, onSubmit, onStop, streaming, inputRef }) {
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    const next = Math.min(element.scrollHeight || 24, MAX_HEIGHT);
    element.style.height = `${next}px`;
    element.style.overflowY = (element.scrollHeight || 24) > MAX_HEIGHT ? "auto" : "hidden";
  }, [value, inputRef]);

  function handleKeyDown(event) {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!streaming) onSubmit();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!streaming) onSubmit();
  }

  return (
    <div className="composer-wrap">
      <form className="composer" onSubmit={handleSubmit} aria-label="Send a message to Genie">
        <div className="composer-box">
          <textarea
            ref={inputRef}
            id="composer-input"
            name="message"
            rows={1}
            maxLength={3000}
            placeholder="Tell Genie what you want to eat…"
            aria-label="Message Genie"
            autoComplete="off"
            enterKeyHint="send"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          <div className="composer-actions">
            <span className="composer-hint">Enter to send · Shift+Enter for a new line</span>
            {value.length > 2600 && <span className="composer-count">{value.length}/3000</span>}
            {streaming ? (
              <button type="button" className="composer-send is-stop" onClick={onStop} aria-label="Stop generating" title="Stop generating">
                <Square size={13} fill="currentColor" aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" className="composer-send" disabled={!value.trim()} aria-label="Send message" title="Send message">
                <ArrowUp size={19} strokeWidth={2.4} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>
      <p className="composer-note">Genie can make mistakes. Review the total and ETA before you confirm an order.</p>
    </div>
  );
}
