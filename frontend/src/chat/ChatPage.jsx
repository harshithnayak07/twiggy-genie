import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDown, PanelLeft, Receipt, ShoppingBag, Sparkle, UtensilsCrossed } from "lucide-react";
import {
  ApiError, createConversation, getCart, getConversation, getProfile, sendApproval, streamMessage,
} from "./api.js";
import { CartPanel } from "./CartPanel.jsx";
import { SidebarPanel } from "./ChatSidebar.jsx";
import { Composer } from "./Composer.jsx";
import { ChatEmptyState, ChatLoadError, ChatLoading, Conversation } from "./MessageList.jsx";
import { CART_TOOLS, dishesFromTools, historyToMessages, mergeCatalog, newMessageId } from "./model.js";
import { readChats, readDishCache, saveChats, saveDishCache, titleFromText } from "./storage.js";

const DEAD_APPROVAL_CODES = new Set([
  "confirmation_expired", "stale_cart", "quote_not_found", "confirmation_used",
  "confirmation_unavailable", "quote_changed", "invalid_confirmation", "extra_approval_unavailable",
]);

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export function ChatPage({
  account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, initialChatId, onSignOut, onSessionExpired,
}) {
  const token = account.token;
  const owner = (account.email || "guest").trim().toLowerCase();
  const isSidebarDesktop = useMediaQuery("(min-width: 981px)");
  const isCartDesktop = useMediaQuery("(min-width: 1180px)");

  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(initialChatId || null);
  const [chats, setChats] = useState(() => readChats(owner));
  const [catalog, setCatalog] = useState(() => readDishCache(owner));
  const [profile, setProfile] = useState(null);
  const [cart, setCart] = useState(null);
  const [cartFlags, setCartFlags] = useState({ loading: true, refreshing: false, error: "" });
  const [composer, setComposer] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [approval, setApproval] = useState(null);
  const [loadingConversation, setLoadingConversation] = useState(Boolean(initialChatId));
  const [loadError, setLoadError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);

  const conversationRef = useRef(initialChatId || null);
  const streamRef = useRef(null);
  const streamingRef = useRef(false);
  const approvalAbortRef = useRef(null);
  const approvalBusyRef = useRef(false);
  const loadAbortRef = useRef(null);
  const cartLoadedRef = useRef(false);
  const scrollRef = useRef(null);
  const composerRef = useRef(null);
  const stickRef = useRef(true);

  const patchMessage = useCallback((id, patch) => {
    setMessages((prev) => prev.map((message) => (
      message.id === id ? { ...message, ...(typeof patch === "function" ? patch(message) : patch) } : message
    )));
  }, []);

  const touchChat = useCallback((id, fallbackTitle = "New chat") => {
    if (!id) return;
    setChats((prev) => {
      const existing = prev.find((chat) => chat.id === id);
      const nextChat = { id, title: existing?.title || fallbackTitle, updatedAt: Date.now() };
      const next = [nextChat, ...prev.filter((chat) => chat.id !== id)].slice(0, 30);
      saveChats(owner, next);
      return next;
    });
  }, [owner]);

  const addDishes = useCallback((dishes) => {
    if (!dishes?.length) return;
    setCatalog((prev) => {
      const next = mergeCatalog(prev, dishes);
      if (next !== prev) saveDishCache(owner, next);
      return next;
    });
  }, [owner]);

  const refreshCart = useCallback(async ({ silent = false } = {}) => {
    if (!token) return;
    setCartFlags({
      loading: !silent && !cartLoadedRef.current,
      refreshing: silent || cartLoadedRef.current,
      error: "",
    });
    try {
      const result = await getCart(token);
      if (result && Array.isArray(result.items)) {
        cartLoadedRef.current = true;
        setCart({ id: result.id, version: result.version, items: result.items, total: result.total });
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        cartLoadedRef.current = true;
        setCart({ id: null, version: 0, items: [], total: 0 });
      } else if (!silent || !cartLoadedRef.current) {
        setCartFlags({
          loading: false,
          refreshing: false,
          error: error instanceof ApiError ? error.message : "Couldn’t load your cart.",
        });
        return;
      }
    }
    setCartFlags({ loading: false, refreshing: false, error: "" });
  }, [token, onSessionExpired]);

  const loadConversation = useCallback(async (id) => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoadingConversation(true);
    setLoadError("");
    setShowJump(false);
    try {
      const data = await getConversation(token, id, controller.signal);
      if (controller.signal.aborted) return;
      const loaded = historyToMessages(data?.messages || []);
      setMessages(loaded);
      setConversationId(id);
      conversationRef.current = id;
      window.history.replaceState(null, "", `${chatHref}/${id}`);
      addDishes(dishesFromTools(loaded.flatMap((message) => message.tools || [])));
      setChats((prev) => {
        if (prev.some((chat) => chat.id === id)) return prev;
        const firstUser = loaded.find((message) => message.role === "user")?.text || "New chat";
        const next = [{ id, title: titleFromText(firstUser), updatedAt: Date.now() }, ...prev].slice(0, 30);
        saveChats(owner, next);
        return next;
      });
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      if (error instanceof ApiError && (error.status === 404 || error.code === "conversation_not_found")) {
        setChats((prev) => {
          const next = prev.filter((chat) => chat.id !== id);
          saveChats(owner, next);
          return next;
        });
        setConversationId(null);
        conversationRef.current = null;
        window.history.replaceState(null, "", chatHref);
        setMessages([]);
        return;
      }
      setLoadError(error instanceof ApiError ? error.message : "Check your connection and try again.");
    } finally {
      if (loadAbortRef.current === controller) loadAbortRef.current = null;
      if (!controller.signal.aborted) setLoadingConversation(false);
    }
  }, [token, chatHref, onSessionExpired, addDishes, owner]);

  const processTool = useCallback((tool) => {
    if (!tool?.ok) return;
    const result = tool.result || {};
    if (tool.name === "get_menu") addDishes(dishesFromTools([tool]));
    if ((tool.name === "add_to_cart" || tool.name === "view_cart") && Array.isArray(result.items)) {
      cartLoadedRef.current = true;
      setCart({ id: result.id, version: result.version, items: result.items, total: result.total });
    }
  }, [addDishes]);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const data = await getProfile(token, controller.signal);
        if (!controller.signal.aborted) setProfile(data);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) onSessionExpired();
      }
    })();
    refreshCart();
    return () => controller.abort();
  }, [token, refreshCart, onSessionExpired]);

  useEffect(() => {
    if (isSidebarDesktop) setHistoryOpen(false);
  }, [isSidebarDesktop]);

  useEffect(() => {
    if (isCartDesktop) setCartOpen(false);
  }, [isCartDesktop]);

  useEffect(() => {
    if (!initialChatId && window.matchMedia("(min-width: 721px)").matches) {
      composerRef.current?.focus({ preventScroll: true });
    }
  }, [initialChatId]);

  useEffect(() => {
    if (initialChatId) loadConversation(initialChatId);
    return () => {
      const load = loadAbortRef.current;
      const stream = streamRef.current;
      const request = approvalAbortRef.current;
      load?.abort();
      stream?.abort();
      request?.abort();
    };
    // Run once per mounted chat page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialChatId) return;
    const prompt = new URLSearchParams(window.location.search).get("prompt");
    if (!prompt) return;
    setComposer(prompt.slice(0, 3000));
    window.history.replaceState(null, "", chatHref);
    requestAnimationFrame(() => {
      const element = composerRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    });
  }, [initialChatId, chatHref]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element || !stickRef.current) return;
    element.scrollTop = element.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (!approval) return undefined;
    const timer = window.setInterval(() => {
      const expiresAt = Date.parse(approval.expiresAt);
      if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
        setApproval((prev) => (prev && prev.expiresAt === approval.expiresAt ? (prev.dead ? prev : { ...prev, dead: true }) : prev));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [approval]);

  function handleScroll() {
    const element = scrollRef.current;
    if (!element) return;
    const hasMessages = messages.length > 0;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const atBottom = !hasMessages || distance < 96;
    stickRef.current = atBottom;
    setShowJump(hasMessages && !atBottom);
  }

  function jumpToLatest() {
    const element = scrollRef.current;
    stickRef.current = true;
    setShowJump(false);
    if (element) element.scrollTop = element.scrollHeight;
  }

  async function runTurn({ text, userId = null, assistantId = null }) {
    const clean = String(text || "").trim();
    if (!clean || streamingRef.current) return;
    const isRetry = Boolean(assistantId && userId);
    const userMsgId = isRetry ? userId : newMessageId("u");
    const replyId = isRetry ? assistantId : newMessageId("a");
    const controller = new AbortController();
    streamRef.current = controller;
    streamingRef.current = true;
    setStreaming(true);
    setComposer("");
    stickRef.current = true;
    setShowJump(false);
    composerRef.current?.focus({ preventScroll: true });

    if (isRetry) {
      setMessages((prev) => prev.map((message) => (
        message.id === replyId
          ? { id: replyId, role: "assistant", text: "", tools: [], status: "streaming", replyTo: userId, retryText: clean }
          : message
      )));
    } else {
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", text: clean },
        { id: replyId, role: "assistant", text: "", tools: [], status: "streaming", replyTo: userMsgId, retryText: clean },
      ]);
    }

    const seenTools = [];
    let sawDone = false;
    let sawError = false;
    let touchedCart = false;

    const patchReply = (patch) => {
      if (controller.signal.aborted) return;
      setMessages((prev) => prev.map((message) => (
        message.id === replyId ? { ...message, ...(typeof patch === "function" ? patch(message) : patch) } : message
      )));
    };

    try {
      let activeId = conversationRef.current;
      if (!activeId) {
        const created = await createConversation(token, controller.signal);
        if (controller.signal.aborted) return;
        activeId = created.id;
        conversationRef.current = activeId;
        setConversationId(activeId);
        touchChat(activeId, titleFromText(clean));
        window.history.replaceState(null, "", `${chatHref}/${activeId}`);
      } else {
        touchChat(activeId);
      }

      await streamMessage({
        token,
        conversationId: activeId,
        message: clean,
        signal: controller.signal,
        onEvent(event, payload) {
          if (controller.signal.aborted) return;
          if (event === "tool") {
            const tool = { name: payload?.name || "tool", ok: Boolean(payload?.ok), result: payload?.result || {} };
            seenTools.push(tool);
            if (tool.ok && CART_TOOLS.has(tool.name)) touchedCart = true;
            processTool(tool);
            patchReply((message) => ({ tools: [...message.tools, tool] }));
          } else if (event === "done") {
            sawDone = true;
            const reply = payload || {};
            const replyTools = Array.isArray(reply.tools) ? reply.tools : [];
            if (replyTools.some((tool) => tool?.ok && CART_TOOLS.has(tool.name))) touchedCart = true;
            patchReply((message) => {
              const tools = message.tools.length
                ? message.tools
                : replyTools.map((tool) => ({ name: tool.name, ok: Boolean(tool.ok), result: tool.result || {} }));
              return { ...message, text: typeof reply.message === "string" ? reply.message : "", tools, status: "done" };
            });
            if (reply.approval) {
              setApproval({
                messageId: replyId,
                orderId: reply.approval.order_id,
                token: reply.approval.confirmation_token,
                expiresAt: reply.approval.expires_at,
                highTotal: Boolean(reply.approval.high_total_approval_required),
                stage: "confirm",
                pending: false,
                error: "",
                dead: false,
              });
            } else if (seenTools.some((tool) => tool.ok && tool.name === "add_to_cart")) {
              setApproval(null);
            }
            addDishes(dishesFromTools(seenTools.length ? seenTools : replyTools));
            touchChat(activeId);
          } else if (event === "error") {
            sawError = true;
            patchReply({ status: "error", error: payload?.message || "Genie couldn’t finish this turn." });
          }
        },
      });

      if (!controller.signal.aborted && !sawDone && !sawError) {
        patchReply({ status: "error", error: "The connection ended before Genie finished. Try again." });
      }
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") {
        setMessages((prev) => prev.map((message) => (
          message.id === replyId && message.status === "streaming" ? { ...message, status: "stopped" } : message
        )));
      } else if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
      } else {
        patchReply({
          status: "error",
          error: error instanceof ApiError ? error.message : "Couldn’t reach Genie. Check your connection and try again.",
        });
      }
    } finally {
      if (streamRef.current === controller) {
        streamRef.current = null;
        streamingRef.current = false;
        setStreaming(false);
      }
      if (touchedCart) refreshCart({ silent: true });
    }
  }

  function submitComposer() {
    const text = composer.trim();
    if (!text || streamingRef.current) return;
    runTurn({ text });
  }

  function sendPrompt(text) {
    if (streamingRef.current) return;
    runTurn({ text });
  }

  function handleRetry(message) {
    if (!message?.retryText || !message?.replyTo || streamingRef.current) return;
    runTurn({ text: message.retryText, userId: message.replyTo, assistantId: message.id });
  }

  function stopTurn() {
    const controller = streamRef.current;
    if (controller) controller.abort();
  }

  function abortActiveWork() {
    streamRef.current?.abort();
    approvalAbortRef.current?.abort();
    loadAbortRef.current?.abort();
    streamRef.current = null;
    approvalBusyRef.current = false;
    streamingRef.current = false;
    setStreaming(false);
  }

  function startNewChat() {
    abortActiveWork();
    setHistoryOpen(false);
    setApproval(null);
    setMessages([]);
    setConversationId(null);
    conversationRef.current = null;
    setLoadError("");
    setLoadingConversation(false);
    setComposer("");
    stickRef.current = true;
    setShowJump(false);
    window.history.replaceState(null, "", chatHref);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  function selectChat(id) {
    setHistoryOpen(false);
    if (id === conversationRef.current) return;
    abortActiveWork();
    setApproval(null);
    setMessages([]);
    setLoadError("");
    setComposer("");
    stickRef.current = true;
    setShowJump(false);
    setConversationId(id);
    conversationRef.current = id;
    loadConversation(id);
  }

  async function approveOrder(stage) {
    if (!approval || approval.pending || approval.dead || approvalBusyRef.current || streamingRef.current) return;
    const originConversation = conversationRef.current;
    if (!originConversation) return;
    approvalBusyRef.current = true;
    const controller = new AbortController();
    approvalAbortRef.current = controller;
    const originMessageId = approval.messageId;
    setApproval((prev) => (prev ? { ...prev, pending: true, error: "" } : prev));

    try {
      const reply = await sendApproval(token, originConversation, {
        order_id: approval.orderId,
        confirmation_token: approval.token,
        approved: true,
        stage,
      }, controller.signal);
      if (controller.signal.aborted || conversationRef.current !== originConversation) return;
      const replyId = newMessageId("a");
      setMessages((prev) => [
        ...prev,
        {
          id: replyId,
          role: "assistant",
          text: typeof reply.message === "string" ? reply.message : "",
          tools: Array.isArray(reply.tools)
            ? reply.tools.map((tool) => ({ name: tool.name, ok: Boolean(tool.ok), result: tool.result || {} }))
            : [],
          status: "done",
        },
      ]);
      if (reply.approval) {
        setApproval((prev) => (prev ? {
          ...prev,
          orderId: reply.approval.order_id,
          token: reply.approval.confirmation_token,
          expiresAt: reply.approval.expires_at,
          highTotal: Boolean(reply.approval.high_total_approval_required),
          stage: "high_total",
          pending: false,
          error: "",
          dead: false,
        } : prev));
      } else {
        setApproval((prev) => (prev && prev.messageId === originMessageId ? null : prev));
      }
      touchChat(originConversation);
      refreshCart({ silent: true });
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") return;
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      const code = error instanceof ApiError ? error.code : "";
      const message = error instanceof ApiError ? error.message : "Couldn’t place the order. Try again.";
      setApproval((prev) => (prev && prev.messageId === originMessageId ? {
        ...prev,
        pending: false,
        error: message,
        dead: prev.dead || DEAD_APPROVAL_CODES.has(code),
      } : prev));
    } finally {
      approvalBusyRef.current = false;
      if (approvalAbortRef.current === controller) approvalAbortRef.current = null;
    }
  }

  function handleSignOut() {
    abortActiveWork();
    onSignOut();
  }

  const cartCount = (cart?.items || []).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const activeChat = chats.find((chat) => chat.id === conversationId);
  const firstUserText = messages.find((message) => message.role === "user")?.text || "";
  const heading = activeChat?.title || (firstUserText ? titleFromText(firstUserText) : "New chat");
  const showThreadTitle = messages.length > 0 || loadingConversation || Boolean(loadError);
  const cartProps = {
    cart: cart || { items: [], total: 0 },
    catalog,
    loading: cartFlags.loading,
    refreshing: cartFlags.refreshing,
    error: cartFlags.error,
    onRefresh: () => refreshCart(),
    cartHref,
  };
  const sidebarProps = {
    account,
    chats,
    activeId: conversationId,
    homeHref,
    onNewChat: startNewChat,
    onSelectChat: selectChat,
    onSignOut: handleSignOut,
  };

  return (
    <div className="chat-app">
      <a className="skip-link" href="#composer-input">Skip to message box</a>

      {isSidebarDesktop && (
        <aside className="chat-sidebar" aria-label="Chat history">
          <SidebarPanel {...sidebarProps} />
        </aside>
      )}

      <div className="chat-main">
        <header className="chat-topbar">
          <div className="topbar-heading">
            {!isSidebarDesktop && (
              <button type="button" className="icon-button" aria-label="Open chat history" onClick={() => setHistoryOpen(true)}>
                <PanelLeft size={20} aria-hidden="true" />
              </button>
            )}
            <h1 className="topbar-brand"><Sparkle size={15} fill="currentColor" aria-hidden="true" /> Genie</h1>
            {showThreadTitle && <span className="topbar-divider" aria-hidden="true">/</span>}
            {showThreadTitle && <span className="topbar-chat" title={heading}>{heading}</span>}
          </div>
          <div className="topbar-actions">
            <a className="cart-button restaurants-link" href={ordersHref} aria-label="View my orders">
              <Receipt size={16} aria-hidden="true" />
              <span className="restaurants-link-label">My orders</span>
            </a>
            <a className="cart-button restaurants-link" href={restaurantsHref} aria-label="Browse restaurants">
              <UtensilsCrossed size={16} aria-hidden="true" />
              <span className="restaurants-link-label">Restaurants</span>
            </a>
            {!isCartDesktop && (
              <button
                type="button"
                className="cart-button"
                onClick={() => setCartOpen(true)}
                aria-label={`Open cart${cartCount ? `, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : ""}`}
              >
                <ShoppingBag size={17} aria-hidden="true" />
                <span className="cart-label">Cart</span>
                {cartCount > 0 && <span className="cart-badge">{cartCount}</span>}
              </button>
            )}
          </div>
        </header>

        <div className="chat-workspace">
          <main className="chat-column" id="chat-main" aria-label="Genie chat">
            <div className="chat-scroll-wrap">
              <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll}>
                <div className="chat-thread">
                  {loadingConversation ? (
                    <ChatLoading />
                  ) : loadError ? (
                    <ChatLoadError message={loadError} onRetry={() => loadConversation(conversationRef.current)} onNewChat={startNewChat} />
                  ) : messages.length === 0 ? (
                    <ChatEmptyState profile={profile} onSuggestion={sendPrompt} />
                  ) : (
                    <Conversation
                      messages={messages}
                      streaming={streaming}
                      catalog={catalog}
                      approval={approval}
                      onQuickPrompt={sendPrompt}
                      onRetry={handleRetry}
                      onApprove={approveOrder}
                    />
                  )}
                </div>
              </div>
              {showJump && !loadingConversation && (
                <button type="button" className="jump-latest" onClick={jumpToLatest}>
                  <ArrowDown size={15} aria-hidden="true" /> Latest
                </button>
              )}
            </div>
            <Composer
              value={composer}
              onChange={setComposer}
              onSubmit={submitComposer}
              onStop={stopTurn}
              streaming={streaming}
              inputRef={composerRef}
            />
          </main>

          {isCartDesktop && (
            <aside className="cart-rail" aria-label="Live cart">
              <CartPanel {...cartProps} />
            </aside>
          )}
        </div>
      </div>

      {!isSidebarDesktop && (
        <Dialog.Root open={historyOpen} onOpenChange={setHistoryOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="chat-overlay" />
            <Dialog.Content className="chat-drawer chat-drawer-left" aria-describedby={undefined}>
              <Dialog.Title className="sr-only">Chat history</Dialog.Title>
              <SidebarPanel {...sidebarProps} onClose={() => setHistoryOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {!isCartDesktop && (
        <Dialog.Root open={cartOpen} onOpenChange={setCartOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="chat-overlay" />
            <Dialog.Content className="chat-drawer chat-drawer-right" aria-describedby={undefined}>
              <CartPanel {...cartProps} onClose={() => setCartOpen(false)} dialogTitle />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
