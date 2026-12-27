import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, Check, CheckCircle2, CircleX, Clock, LoaderCircle, LogOut, Receipt, RefreshCw,
  RotateCcw, ShoppingBag, Timer, UtensilsCrossed, X,
} from "lucide-react";
import { Brand } from "../components/Brand.jsx";
import { dishPhoto, formatMoney, statusLabel } from "../chat/format.js";
import { ApiError, cancelOrder as requestCancel, getDish, listOrders as fetchOrders, trackOrder as requestTrack } from "../cart/api.js";

const ORDER_STEPS = [
  { key: "confirmed", label: "Confirmed" },
  { key: "preparing", label: "Preparing" },
  { key: "out_for_delivery", label: "On the way" },
  { key: "delivered", label: "Delivered" },
];
const ACTIVE_STATUSES = new Set(["confirmed", "preparing", "out_for_delivery"]);
const CANCELLABLE_STATUSES = new Set(["confirmed", "preparing"]);
const FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active" },
  { key: "delivered", label: "Delivered" },
  { key: "cancelled", label: "Cancelled" },
];

function formatDateTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function formatArrival(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

function shortId(id) {
  return String(id || "").slice(0, 8);
}

function matchesFilter(order, filter) {
  if (filter === "all") return true;
  if (filter === "active") return ACTIVE_STATUSES.has(order.status);
  return order.status === filter;
}

function Thumb({ name }) {
  const photo = dishPhoto(name);
  return (
    <span className="orders-thumb">
      {photo ? (
        <img src={`${import.meta.env.BASE_URL}food/${photo}.webp`} alt="" width={48} height={48} loading="lazy" decoding="async" />
      ) : (
        <UtensilsCrossed size={20} aria-hidden="true" />
      )}
    </span>
  );
}

function OrdersHeader({ account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut }) {
  const initial = (account.email || "?").trim().charAt(0).toUpperCase();
  return (
    <header className="site-header">
      <div className="shell header-inner restaurants-header-inner cart-header-inner">
        <Brand href={homeHref} />
        <nav className="main-nav restaurants-nav cart-nav" aria-label="Main navigation">
          <a href={restaurantsHref}>Restaurants</a>
          <a href={chatHref}>Genie</a>
          <a href={cartHref}>Cart</a>
          <a href={ordersHref} aria-current="page">My orders</a>
        </nav>
        <div className="header-actions restaurants-account cart-account">
          <span className="restaurants-user" title={account.email}>
            <span className="restaurants-avatar" aria-hidden="true">{initial}</span>
            <span className="restaurants-user-email">{account.email}</span>
          </span>
          <button type="button" className="text-button restaurants-signout" onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function OrdersFooter({ homeHref, chatHref, restaurantsHref, cartHref, ordersHref }) {
  return (
    <footer className="restaurants-footer">
      <div className="shell restaurants-footer-inner">
        <Brand href={homeHref} />
        <p>Good food, chosen your way.</p>
        <nav aria-label="Footer navigation">
          <a href={restaurantsHref}>Restaurants</a>
          <a href={chatHref}>Ask Genie</a>
          <a href={cartHref}>Cart</a>
          <a href={ordersHref}>My orders</a>
        </nav>
      </div>
    </footer>
  );
}

function OrderProgress({ status }) {
  const current = ORDER_STEPS.findIndex((step) => step.key === status);
  if (status === "cancelled" || current < 0) return null;
  return (
    <ol className="cart-order-progress orders-progress" aria-label={`Order progress: ${statusLabel(status)}`}>
      {ORDER_STEPS.map((step, index) => {
        const state = index < current ? "is-done" : index === current ? "is-active" : "";
        return (
          <li key={step.key} className={state} aria-current={index === current ? "step" : undefined}>
            <span className="cart-progress-dot" aria-hidden="true">{index < current ? <Check size={12} /> : null}</span>
            <span>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function statusSummary(order) {
  const arrival = formatArrival(order.estimated_delivery_at);
  if (order.status === "cancelled") return "This order was cancelled before delivery.";
  if (order.status === "delivered") return "Delivered. We hope you enjoyed it.";
  if (order.status === "out_for_delivery") {
    return arrival ? `On the way. Estimated arrival around ${arrival}.` : "On the way to you.";
  }
  if (order.status === "preparing") {
    return arrival ? `The kitchen is preparing it. Arriving around ${arrival}.` : "The kitchen is preparing your order.";
  }
  return arrival ? `Order confirmed. Estimated arrival around ${arrival}.` : "Order confirmed. We'll keep the status updated here.";
}

function OrderCard({
  order, details, tracking, cancelling, confirming, onTrack, onAskCancel, onKeep, onConfirmCancel,
}) {
  const status = order.status || "confirmed";
  const canCancel = CANCELLABLE_STATUSES.has(status);
  const active = ACTIVE_STATUSES.has(status);
  const placed = formatDateTime(order.created_at || order.confirmed_at);
  const count = (order.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  return (
    <article className={`orders-card is-${status}`} aria-labelledby={`order-${order.id}-title`}>
      <header className="orders-card-head">
        <div className="orders-card-id">
          <span className="orders-card-icon" aria-hidden="true">
            {status === "cancelled" ? <CircleX size={19} /> : status === "delivered" ? <CheckCircle2 size={19} /> : <Receipt size={19} />}
          </span>
          <div>
            <h2 id={`order-${order.id}-title`}>Order #{shortId(order.id)}</h2>
            <p>
              {placed && <span>{placed}</span>}
              {placed && <span aria-hidden="true"> · </span>}
              <span>{count} {count === 1 ? "item" : "items"}</span>
            </p>
          </div>
        </div>
        <div className="orders-card-head-side">
          <span className={`cart-status-badge is-${status}`}>{statusLabel(status)}</span>
          <button
            type="button"
            className="cart-icon-btn"
            onClick={() => onTrack(order)}
            disabled={tracking}
            aria-label={`Refresh status for order ${shortId(order.id)}`}
            title="Refresh status"
          >
            <RefreshCw className={tracking ? "cart-spin" : ""} size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <p className="orders-card-status" aria-live="polite">{statusSummary(order)}</p>
      <OrderProgress status={status} />

      <ul className="orders-lines">
        {(order.items || []).map((item) => {
          const name = details[item.dish_id]?.name || `Dish ${item.dish_id}`;
          return (
            <li key={item.dish_id}>
              <Thumb name={name} />
              <div className="orders-line-copy">
                <strong>{name}</strong>
                <span>{item.quantity} × {formatMoney(item.unit_price)}</span>
              </div>
              <span className="orders-line-total">{formatMoney(Number(item.unit_price) * item.quantity)}</span>
            </li>
          );
        })}
      </ul>

      {confirming && (
        <div className="orders-cancel-confirm" role="group" aria-label={`Confirm cancellation for order ${shortId(order.id)}`}>
          <div>
            <strong>Cancel this order?</strong>
            <p>The kitchen will stop preparing it. This can't be undone.</p>
          </div>
          <div className="orders-cancel-actions">
            <button type="button" className="orders-btn is-ghost" onClick={onKeep} disabled={cancelling}>
              Keep order
            </button>
            <button type="button" className="orders-btn is-danger" onClick={onConfirmCancel} disabled={cancelling}>
              {cancelling ? <LoaderCircle className="cart-spin" size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
              {cancelling ? "Cancelling…" : "Yes, cancel order"}
            </button>
          </div>
        </div>
      )}

      <footer className="orders-card-foot">
        <div className="orders-total">
          <span>Total</span>
          <strong>{formatMoney(order.total)}</strong>
        </div>
        <div className="orders-card-actions">
          {active && order.eta_minutes != null && status !== "out_for_delivery" && (
            <span className="orders-eta"><Timer size={14} aria-hidden="true" /> {order.eta_minutes} min ETA</span>
          )}
          {canCancel && !confirming && (
            <button type="button" className="orders-btn is-ghost" onClick={() => onAskCancel(order)}>
              Cancel order
            </button>
          )}
        </div>
      </footer>
    </article>
  );
}

export function OrdersPage({
  account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut, onSessionExpired,
}) {
  const token = account.token;
  const [orders, setOrders] = useState([]);
  const [details, setDetails] = useState({});
  const [pageStatus, setPageStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [trackingId, setTrackingId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const requestedDishesRef = useRef(new Set());

  const loadDishDetails = useCallback(async (ids, signal) => {
    const missing = [...new Set((ids || []).filter(Boolean))].filter((id) => !requestedDishesRef.current.has(id));
    if (missing.length === 0) return;
    missing.forEach((id) => requestedDishesRef.current.add(id));
    const results = await Promise.allSettled(missing.map((id) => getDish(token, id, signal)));
    if (signal?.aborted) {
      missing.forEach((id) => requestedDishesRef.current.delete(id));
      return;
    }
    setDetails((previous) => {
      const next = { ...previous };
      results.forEach((result, index) => {
        if (result.status === "fulfilled" && result.value) next[missing[index]] = result.value;
        else requestedDishesRef.current.delete(missing[index]);
      });
      return next;
    });
  }, [token]);

  const dishIdsOf = (rows) => rows.flatMap((order) => (order.items || []).map((item) => item.dish_id));

  useEffect(() => {
    const controller = new AbortController();
    setPageStatus("loading");
    setLoadError("");
    (async () => {
      try {
        const result = await fetchOrders(token, controller.signal);
        if (controller.signal.aborted) return;
        const rows = Array.isArray(result) ? result : [];
        setOrders(rows);
        setPageStatus("ready");
        loadDishDetails(dishIdsOf(rows), controller.signal);
      } catch (error) {
        if (error?.name === "AbortError" || controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
          return;
        }
        setLoadError(error instanceof ApiError ? error.message : "Couldn't load your orders. Check your connection and try again.");
        setPageStatus("error");
      }
    })();
    return () => controller.abort();
  }, [token, reloadKey, onSessionExpired, loadDishDetails]);

  const hasActive = orders.some((order) => ACTIVE_STATUSES.has(order.status));

  const refreshAll = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      const result = await fetchOrders(token);
      const rows = Array.isArray(result) ? result : [];
      setOrders(rows);
      setPageStatus("ready");
      setLoadError("");
      loadDishDetails(dishIdsOf(rows));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      if (!silent) setNotice({ type: "error", message: error instanceof ApiError ? error.message : "Couldn't refresh your orders. Try again." });
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, [token, onSessionExpired, loadDishDetails]);

  useEffect(() => {
    if (!hasActive || pageStatus !== "ready") return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshAll({ silent: true });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [hasActive, pageStatus, refreshAll]);

  const replaceOrder = useCallback((updated) => {
    setOrders((previous) => previous.map((order) => (order.id === updated.id ? updated : order)));
  }, []);

  async function trackOne(order) {
    if (trackingId) return;
    setTrackingId(order.id);
    setNotice(null);
    try {
      const updated = await requestTrack(token, order.id);
      replaceOrder(updated);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setNotice({ type: "error", message: error instanceof ApiError ? error.message : "Couldn't refresh this order. Try again." });
    } finally {
      setTrackingId(null);
    }
  }

  async function confirmCancel(order) {
    if (cancellingId) return;
    setCancellingId(order.id);
    setNotice(null);
    try {
      const updated = await requestCancel(token, order.id);
      replaceOrder(updated);
      setConfirmCancelId(null);
      setNotice({ type: "success", message: `Order #${shortId(order.id)} was cancelled.` });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      const message = error instanceof ApiError ? error.message : "Couldn't cancel this order. Try again.";
      setConfirmCancelId(null);
      setNotice({ type: "error", message });
      if (error instanceof ApiError && error.code === "order_not_cancellable") {
        try {
          replaceOrder(await requestTrack(token, order.id));
        } catch {
          // The next refresh will reconcile the order status.
        }
      }
    } finally {
      setCancellingId(null);
    }
  }

  const counts = useMemo(() => ({
    all: orders.length,
    active: orders.filter((order) => ACTIVE_STATUSES.has(order.status)).length,
    delivered: orders.filter((order) => order.status === "delivered").length,
    cancelled: orders.filter((order) => order.status === "cancelled").length,
  }), [orders]);
  const visible = useMemo(() => orders.filter((order) => matchesFilter(order, filter)), [orders, filter]);

  const headerProps = { account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut };
  const footerProps = { homeHref, chatHref, restaurantsHref, cartHref, ordersHref };

  return (
    <div className="restaurants-page orders-page">
      <a className="skip-link" href="#main">Skip to content</a>
      <OrdersHeader {...headerProps} />

      <main id="main" className="orders-main">
        <section className="orders-hero" aria-labelledby="orders-title">
          <div className="shell orders-hero-inner">
            <div>
              <p className="eyebrow"><span aria-hidden="true" /> My orders</p>
              <h1 id="orders-title">Every meal, <em>tracked to your door.</em></h1>
              <p className="orders-lede">
                Follow active orders as they move from the kitchen to your doorstep, look back at past
                favourites, or cancel an order before it leaves the restaurant.
              </p>
            </div>
            <dl className="orders-stats" aria-label="Order summary">
              <div>
                <dt>Orders placed</dt>
                <dd>{counts.all}</dd>
              </div>
              <div>
                <dt>Active now</dt>
                <dd>{counts.active}</dd>
              </div>
              <div>
                <dt>Delivered</dt>
                <dd>{counts.delivered}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="shell orders-body" aria-label="Order history">
          <div className="orders-toolbar">
            <div className="orders-tabs" role="tablist" aria-label="Filter orders">
              {FILTERS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.key}
                  className={`orders-tab${filter === item.key ? " is-active" : ""}`}
                  onClick={() => setFilter(item.key)}
                >
                  {item.label}
                  <span>{counts[item.key]}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="orders-btn is-ghost orders-refresh"
              onClick={() => refreshAll()}
              disabled={refreshing || pageStatus === "loading"}
            >
              <RefreshCw className={refreshing ? "cart-spin" : ""} size={15} aria-hidden="true" />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>

          {notice && (
            <div className={`cart-alert orders-notice is-${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
              {notice.type === "error" ? <AlertCircle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
              <span>{notice.message}</span>
              <button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>
                <X size={15} aria-hidden="true" />
              </button>
            </div>
          )}

          {pageStatus === "loading" && (
            <div className="orders-list" aria-busy="true">
              <p className="sr-only" role="status">Loading your orders…</p>
              {[0, 1].map((index) => (
                <div key={index} className="orders-card orders-skeleton">
                  <span className="cart-skel-line is-title" />
                  <span className="cart-skel-line" />
                  <span className="cart-skel-row" />
                  <span className="cart-skel-row" />
                </div>
              ))}
            </div>
          )}

          {pageStatus === "error" && (
            <div className="orders-state" role="alert">
              <span className="orders-state-icon"><AlertCircle size={26} aria-hidden="true" /></span>
              <h2>Couldn't load your orders</h2>
              <p>{loadError || "Check your connection and try again."}</p>
              <div className="orders-state-actions">
                <button type="button" className="button button-dark" onClick={() => setReloadKey((value) => value + 1)}>
                  <RefreshCw size={16} aria-hidden="true" /> Try again
                </button>
                <a className="text-button cart-text-link" href={restaurantsHref}>Browse restaurants</a>
              </div>
            </div>
          )}

          {pageStatus === "ready" && orders.length === 0 && (
            <div className="orders-state">
              <span className="orders-state-icon"><ShoppingBag size={26} aria-hidden="true" /></span>
              <h2>No orders yet.</h2>
              <p>When you place an order with Genie or from a restaurant menu, it will show up here with live tracking.</p>
              <div className="orders-state-actions">
                <a className="button button-dark" href={restaurantsHref}>Browse restaurants</a>
                <a className="text-button cart-text-link" href={chatHref}>Ask Genie</a>
              </div>
            </div>
          )}

          {pageStatus === "ready" && orders.length > 0 && visible.length === 0 && (
            <div className="orders-state orders-state-compact">
              <span className="orders-state-icon"><Clock size={24} aria-hidden="true" /></span>
              <h2>No {filter} orders right now.</h2>
              <p>Switch to another filter to see the rest of your order history.</p>
              <div className="orders-state-actions">
                <button type="button" className="button button-dark" onClick={() => setFilter("all")}>
                  <RotateCcw size={16} aria-hidden="true" /> Show all orders
                </button>
              </div>
            </div>
          )}

          {pageStatus === "ready" && visible.length > 0 && (
            <div className="orders-list">
              {visible.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  details={details}
                  tracking={trackingId === order.id}
                  cancelling={cancellingId === order.id}
                  confirming={confirmCancelId === order.id}
                  onTrack={trackOne}
                  onAskCancel={(item) => setConfirmCancelId(item.id)}
                  onKeep={() => setConfirmCancelId(null)}
                  onConfirmCancel={() => confirmCancel(order)}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      <OrdersFooter {...footerProps} />
    </div>
  );
}
