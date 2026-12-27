import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, CircleX, Clock, Info, LoaderCircle, LogOut, MapPin,
  Minus, Plus, Receipt, RefreshCw, ShieldCheck, ShoppingBag, Sparkle, Timer, Trash2, UtensilsCrossed, X,
} from "lucide-react";
import { Brand } from "../components/Brand.jsx";
import { dishPhoto, formatMoney, formatTimeLeft, statusLabel, vegKind } from "../chat/format.js";
import { allergenLabel } from "../menu/menuOptions.js";
import {
  ApiError, approveHighTotal as requestHighTotalApproval,
  confirmOrder as requestConfirm, getCart as fetchCart, getDish, getProfile,
  placeOrder as requestPlacement, previewOrder as requestPreview, removeCartItem,
  setCartItemQuantity, trackOrder as requestTrack,
} from "./api.js";

const EMPTY_CART = { id: null, version: 0, items: [], total: "0" };
const DEAD_PREVIEW_CODES = new Set([
  "confirmation_expired", "stale_cart", "quote_not_found", "confirmation_used",
  "confirmation_unavailable", "quote_changed", "invalid_confirmation", "extra_approval_unavailable",
]);
const ORDER_STEPS = [
  { key: "confirmed", label: "Confirmed" },
  { key: "preparing", label: "Preparing" },
  { key: "out_for_delivery", label: "On the way" },
  { key: "delivered", label: "Delivered" },
];
const ACTIVE_ORDER_STATUSES = new Set(["confirmed", "preparing", "out_for_delivery"]);

function emptyApproval() {
  return { stage: "confirm", pending: false, error: "", dead: false };
}

function normalizeCart(result) {
  return {
    id: result?.id || null,
    version: Number(result?.version) || 0,
    items: Array.isArray(result?.items) ? result.items : [],
    total: result?.total ?? "0",
  };
}

function cartCount(items) {
  return (items || []).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
}

function itemName(details, dishId) {
  return details[dishId]?.name || `Dish ${dishId}`;
}

function formatArrival(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

function DishThumb({ name, small = false }) {
  const photo = dishPhoto(name);
  return (
    <span className={`cart-thumb${small ? " is-small" : ""}`}>
      {photo ? (
        <img src={`${import.meta.env.BASE_URL}food/${photo}.webp`} alt="" width={small ? 40 : 72} height={small ? 40 : 72} loading="lazy" decoding="async" />
      ) : (
        <UtensilsCrossed size={small ? 18 : 24} aria-hidden="true" />
      )}
    </span>
  );
}

function DietMark({ vegType }) {
  const kind = vegKind(vegType);
  const label = kind === "veg" ? "Vegetarian" : kind === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <span className={`diet-mark is-${kind}`} role="img" aria-label={label} title={label}>
      <span />
    </span>
  );
}

function CartHeader({ account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut }) {
  const initial = (account.email || "?").trim().charAt(0).toUpperCase();
  return (
    <header className="site-header">
      <div className="shell header-inner restaurants-header-inner cart-header-inner">
        <Brand href={homeHref} />
        <nav className="main-nav restaurants-nav cart-nav" aria-label="Main navigation">
          <a href={restaurantsHref}>Restaurants</a>
          <a href={chatHref}>Genie</a>
          <a href={cartHref} aria-current="page">Cart</a>
          <a href={ordersHref}>My orders</a>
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

function CartFooter({ homeHref, chatHref, restaurantsHref, cartHref, ordersHref }) {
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

function CartNotice({ notice, onDismiss }) {
  if (!notice) return null;
  const Icon = notice.type === "error" ? AlertCircle : notice.type === "success" ? CheckCircle2 : Info;
  return (
    <div className={`cart-alert is-${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
      <Icon size={16} aria-hidden="true" />
      <span>{notice.message}</span>
      <button type="button" aria-label="Dismiss message" onClick={onDismiss}>
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

function CartLine({ line, dish, pending, disabled, onQuantity }) {
  const name = dish?.name || `Dish ${line.dish_id}`;
  const quantity = Number(line.quantity) || 0;
  const unitPrice = Number(line.unit_price);
  const allergens = Array.isArray(dish?.allergens) ? dish.allergens : [];
  const metaParts = [];
  if (dish?.restaurant_name) metaParts.push(dish.restaurant_name);
  if (allergens.length) metaParts.push(`Contains ${allergens.map(allergenLabel).join(", ")}`);

  return (
    <li className={`cart-line${pending ? " is-pending" : ""}`} aria-busy={pending || undefined}>
      <DishThumb name={name} />
      <div className="cart-line-copy">
        <span className="cart-line-title">
          {dish?.veg_type && <DietMark vegType={dish.veg_type} />}
          <strong>{name}</strong>
        </span>
        {metaParts.length > 0 && <span className="cart-line-meta">{metaParts.join(" · ")}</span>}
        <span className="cart-line-unit">{formatMoney(unitPrice)} each</span>
      </div>
      <div className="cart-line-side">
        <strong className="cart-line-total">{formatMoney(unitPrice * quantity)}</strong>
        <div className="cart-qty" role="group" aria-label={`Quantity for ${name}`}>
          <button
            type="button"
            onClick={() => onQuantity(line, quantity - 1)}
            disabled={disabled || pending}
            aria-label={quantity <= 1 ? `Remove ${name} from cart` : `Decrease ${name} quantity`}
            title={quantity <= 1 ? "Remove from cart" : "Decrease quantity"}
          >
            {pending ? (
              <LoaderCircle className="cart-spin" size={15} aria-hidden="true" />
            ) : quantity <= 1 ? (
              <Trash2 size={15} aria-hidden="true" />
            ) : (
              <Minus size={15} aria-hidden="true" />
            )}
          </button>
          <span aria-live="polite" aria-label={`${quantity} in cart`}>{quantity}</span>
          <button
            type="button"
            onClick={() => onQuantity(line, quantity + 1)}
            disabled={disabled || pending || quantity >= 100}
            aria-label={`Increase ${name} quantity`}
            title={quantity >= 100 ? "Maximum 100 per dish" : "Increase quantity"}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}

function CartHero({ activeStep, orderPlaced, count, total }) {
  const steps = [
    { title: "Cart", copy: "Adjust dishes and quantities" },
    { title: "Order preview", copy: "Lock the total and delivery estimate" },
    { title: "Approval", copy: "You confirm before it's placed" },
  ];
  return (
    <section className="cart-hero" aria-labelledby="cart-title">
      <div className="shell cart-hero-inner">
        <div className="cart-hero-copy">
          <p className="eyebrow"><span aria-hidden="true" /> Checkout</p>
          <h1 id="cart-title">Your cart, <em>ready when you are.</em></h1>
          <p className="cart-lede">
            Check every dish, preview the final total and delivery time, then approve the order yourself.
            Nothing is placed without your say-so.
          </p>
        </div>
        <aside className="cart-steps-card" aria-label="Checkout progress">
          <span className="cart-steps-kicker"><Sparkle size={14} fill="currentColor" aria-hidden="true" /> Secure checkout</span>
          <ol className="cart-steps">
            {steps.map((step, index) => {
              const done = orderPlaced || index < activeStep;
              const active = !orderPlaced && index === activeStep;
              return (
                <li key={step.title} className={done ? "is-done" : active ? "is-active" : ""} aria-current={active ? "step" : undefined}>
                  <span className="cart-step-mark" aria-hidden="true">
                    {done ? <Check size={14} /> : index + 1}
                  </span>
                  <span className="cart-step-copy">
                    <strong>{step.title}</strong>
                    <small>{step.copy}</small>
                  </span>
                </li>
              );
            })}
          </ol>
          {!orderPlaced && count > 0 && (
            <p className="cart-steps-meta" aria-live="polite">{count} {count === 1 ? "item" : "items"} · {formatMoney(total)}</p>
          )}
        </aside>
      </div>
    </section>
  );
}

function EmptyCart({ restaurantsHref, chatHref }) {
  return (
    <div className="cart-empty">
      <span className="cart-empty-icon"><ShoppingBag size={26} aria-hidden="true" /></span>
      <h3>Nothing in your cart yet.</h3>
      <p>Find a dish you like from the restaurants, or ask Genie to pick something that fits your taste and budget.</p>
      <div className="cart-empty-actions">
        <a className="button button-dark" href={restaurantsHref}>
          Browse restaurants <ArrowRight size={17} aria-hidden="true" />
        </a>
        <a className="text-button cart-text-link" href={chatHref}>Ask Genie</a>
      </div>
    </div>
  );
}

function SummaryPanel({
  count, total, profile, busy, pendingDish, previewing, onPreview,
}) {
  const hasSavedLocation = Boolean(profile && (
    (typeof profile.city === "string" && profile.city.trim())
    || (profile.latitude != null && profile.longitude != null)
  ));
  return (
    <div className="checkout-panel">
      <header className="checkout-head">
        <span className="checkout-icon"><Receipt size={19} aria-hidden="true" /></span>
        <div>
          <h2>Order summary</h2>
          <p>{count > 0 ? `${count} ${count === 1 ? "item" : "items"} in your cart` : "Your cart is empty"}</p>
        </div>
      </header>

      <div className="checkout-total-block">
        <span>Total</span>
        <strong>{formatMoney(total)}</strong>
      </div>
      <p className="checkout-caption">The total updates as you edit your cart. Delivery time is calculated when you preview.</p>

      <button
        type="button"
        className="button button-dark cart-primary-btn"
        onClick={onPreview}
        disabled={count === 0 || busy || Boolean(pendingDish)}
      >
        {previewing ? <LoaderCircle className="cart-spin" size={18} aria-hidden="true" /> : <Receipt size={18} aria-hidden="true" />}
        {previewing ? "Preparing preview…" : "Preview order"}
      </button>

      <div className="checkout-trust">
        <p><ShieldCheck size={16} aria-hidden="true" /><span>You approve every order yourself.</span></p>
        <p><Clock size={16} aria-hidden="true" /><span>Previews hold the price and ETA for 5 minutes.</span></p>
        <p>
          <MapPin size={16} aria-hidden="true" />
          <span>
            {profile && !hasSavedLocation
              ? "Your profile has no delivery city or coordinates yet. Add one before checkout."
              : profile?.city
                ? `Delivery estimate based on your profile city, ${profile.city}.`
                : "Delivery estimates use the city or coordinates in your profile."}
          </span>
        </p>
      </div>
    </div>
  );
}

function PreviewPanel({
  preview, details, approval, expired, remaining, quoteStage, highTotal, highStep,
  actionLabel, onApprove, onPreviewAgain,
}) {
  const { items = [] } = preview;
  const locked = expired || approval.dead;
  const expiresAt = formatArrival(preview.confirmation_expires_at);
  return (
    <div className="checkout-panel">
      <header className="checkout-head preview-head">
        <span className="checkout-icon is-dark"><Receipt size={19} aria-hidden="true" /></span>
        <div>
          <h2>Order preview</h2>
          <p>
            Order #{String(preview.id || "").slice(0, 8)}
            {highStep ? " · Step 2 of 2 · High total" : highTotal ? " · Step 1 of 2 · Confirm order" : " · Review before placing"}
          </p>
        </div>
        <strong className="preview-total">{formatMoney(preview.total)}</strong>
      </header>

      <ul className="preview-lines">
        {items.map((item) => (
          <li key={item.dish_id}>
            <span><b>{item.quantity} ×</b> {itemName(details, item.dish_id)}</span>
            <span>{formatMoney(Number(item.unit_price) * item.quantity)}</span>
          </li>
        ))}
      </ul>

      <dl className="preview-meta">
        <div>
          <dt><Clock size={14} aria-hidden="true" /> Estimated delivery</dt>
          <dd>
            {preview.eta_minutes != null ? `${preview.eta_minutes} min` : "After confirmation"}
            <small>{preview.eta_basis === "coordinates" ? "From your saved coordinates" : "From your city centre"}</small>
          </dd>
        </div>
        <div>
          <dt><Timer size={14} aria-hidden="true" /> Preview expires</dt>
          <dd className={expired ? "is-expired" : remaining != null && remaining < 30000 ? "is-urgent" : ""}>
            {expired ? "Expired" : remaining != null ? `in ${formatTimeLeft(remaining)}` : "Shortly"}
            <small>{expiresAt ? `Valid until ${expiresAt}` : "Price and ETA are held for 5 min"}</small>
          </dd>
        </div>
      </dl>

      {highTotal && !locked && (
        <p className={`preview-note${highStep ? " is-step" : ""}`}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            {highStep
              ? "Order confirmed. Approve the total above ₹2,000 one more time to place it."
              : "Orders above ₹2,000 need a second approval after this one."}
          </span>
        </p>
      )}

      {approval.error && (
        <p className="cart-alert is-error preview-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{approval.error}</span>
        </p>
      )}

      {locked ? (
        <div className="preview-locked" role="status">
          <div className="preview-locked-copy">
            <AlertCircle size={18} aria-hidden="true" />
            <span>
              <strong>{expired ? "This preview has expired." : "This preview can no longer be used."}</strong>
              Generate a fresh preview to see the current total and delivery estimate.
            </span>
          </div>
          <button
            type="button"
            className="button button-dark cart-primary-btn"
            onClick={onPreviewAgain}
            disabled={quoteStage !== "idle"}
          >
            {quoteStage === "previewing" ? (
              <LoaderCircle className="cart-spin" size={18} aria-hidden="true" />
            ) : (
              <RefreshCw size={17} aria-hidden="true" />
            )}
            {quoteStage === "previewing" ? "Preparing preview…" : "Preview again"}
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="button button-lime cart-primary-btn cart-approve-btn"
            onClick={onApprove}
            disabled={approval.pending || quoteStage !== "idle"}
          >
            {approval.pending ? (
              <LoaderCircle className="cart-spin" size={18} aria-hidden="true" />
            ) : (
              <CheckCircle2 size={18} aria-hidden="true" />
            )}
            {actionLabel}
          </button>
          <p className="preview-hint">
            <ShieldCheck size={14} aria-hidden="true" />
            Your cart stays as it is until you press this button.
          </p>
        </>
      )}
    </div>
  );
}

function OrderProgress({ status }) {
  const current = ORDER_STEPS.findIndex((step) => step.key === status);
  if (status === "cancelled" || current < 0) return null;
  return (
    <ol className="cart-order-progress" aria-label="Order progress">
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

function OrderPlaced({
  order, details, chatHref, restaurantsHref, ordersHref, tracking, trackError, onTrack,
}) {
  const status = order.status || "confirmed";
  const cancelled = status === "cancelled";
  const delivered = status === "delivered";
  const active = ACTIVE_ORDER_STATUSES.has(status);
  const arrival = formatArrival(order.estimated_delivery_at);
  let lede = "This order won't be prepared or delivered.";
  if (!cancelled) {
    if (delivered) lede = "This order has been delivered. We hope you enjoyed it.";
    else if (arrival) lede = `The kitchen is on it. Estimated arrival around ${arrival}.`;
    else if (order.eta_minutes != null) lede = `The kitchen is on it. Estimated delivery in ${order.eta_minutes} minutes.`;
    else lede = "The kitchen is on it. We'll keep the status updated here.";
  }

  return (
    <section className={`cart-success${cancelled ? " is-cancelled" : ""}`} aria-labelledby="order-placed-title">
      <span className="cart-success-mark" aria-hidden="true">
        {cancelled ? <CircleX size={28} /> : <CheckCircle2 size={28} />}
      </span>
      <p className="eyebrow cart-success-eyebrow"><span aria-hidden="true" /> {cancelled ? "Order cancelled" : "Order confirmed"}</p>
      <h1 id="order-placed-title">{cancelled ? "That order is cancelled." : <>Your order is <em>on its way.</em></>}</h1>
      <p className="cart-success-lede">{lede}</p>

      <div className="cart-success-topline">
        <span className={`cart-status-badge is-${status}`}>{statusLabel(status)}</span>
        <span>Order #{String(order.id || "").slice(0, 8)}</span>
        <button type="button" className="cart-track-btn" onClick={onTrack} disabled={tracking}>
          <RefreshCw className={tracking ? "cart-spin" : ""} size={15} aria-hidden="true" />
          {tracking ? "Checking…" : "Refresh status"}
        </button>
      </div>

      <OrderProgress status={status} />

      {trackError && (
        <p className="cart-alert is-error" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{trackError}</span>
        </p>
      )}

      <div className="cart-success-grid">
        <div className="cart-success-card">
          <h2>Order details</h2>
          <ul className="preview-lines">
            {(order.items || []).map((item) => (
              <li key={item.dish_id}>
                <span><b>{item.quantity} ×</b> {itemName(details, item.dish_id)}</span>
                <span>{formatMoney(Number(item.unit_price) * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <div className="success-total">
            <span>Total</span>
            <strong>{formatMoney(order.total)}</strong>
          </div>
        </div>

        <div className="cart-success-card">
          <h2>Delivery</h2>
          <dl className="success-facts">
            <div>
              <dt><Clock size={14} aria-hidden="true" /> Status</dt>
              <dd>{statusLabel(status)}</dd>
            </div>
            <div>
              <dt><Timer size={14} aria-hidden="true" /> Estimated delivery</dt>
              <dd>
                {cancelled ? "Not scheduled" : delivered ? "Delivered" : arrival || (order.eta_minutes != null ? `${order.eta_minutes} min` : "Updating")}
              </dd>
            </div>
            <div>
              <dt><Receipt size={14} aria-hidden="true" /> Order ID</dt>
              <dd className="is-id">{order.id}</dd>
            </div>
          </dl>
          <div className="cart-success-actions">
            <a className="button button-dark" href={restaurantsHref}>Order something else</a>
            <a className="text-button cart-text-link" href={ordersHref}>Track in my orders <ArrowRight size={16} aria-hidden="true" /></a>
            <a className="text-button cart-text-link" href={chatHref}>Ask Genie</a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CartPage({
  account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut, onSessionExpired,
}) {
  const token = account.token;
  const [cart, setCart] = useState(null);
  const [details, setDetails] = useState({});
  const [profile, setProfile] = useState(null);
  const [pageStatus, setPageStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingDish, setPendingDish] = useState(null);
  const [notice, setNotice] = useState(null);
  const [preview, setPreview] = useState(null);
  const [quoteStage, setQuoteStage] = useState("idle");
  const [approval, setApproval] = useState(emptyApproval);
  const [order, setOrder] = useState(null);
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState("");
  const [now, setNow] = useState(() => Date.now());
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

  useEffect(() => {
    const controller = new AbortController();
    setPageStatus("loading");
    setLoadError("");
    (async () => {
      try {
        const result = await fetchCart(token, controller.signal);
        if (controller.signal.aborted) return;
        const next = normalizeCart(result);
        setCart(next);
        setPageStatus("ready");
        loadDishDetails(next.items.map((line) => line.dish_id), controller.signal);
      } catch (error) {
        if (error?.name === "AbortError" || controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) {
          onSessionExpired();
          return;
        }
        if (error instanceof ApiError && error.status === 404) {
          setCart(EMPTY_CART);
          setPageStatus("ready");
          return;
        }
        setLoadError(error instanceof ApiError ? error.message : "Couldn't load your cart. Check your connection and try again.");
        setPageStatus("error");
      }
    })();
    return () => controller.abort();
  }, [token, reloadKey, onSessionExpired, loadDishDetails]);

  useEffect(() => {
    const controller = new AbortController();
    getProfile(token, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setProfile(result);
      })
      .catch((error) => {
        if (error?.name === "AbortError") return;
        if (error instanceof ApiError && error.status === 401) onSessionExpired();
      });
    return () => controller.abort();
  }, [token, onSessionExpired]);

  useEffect(() => {
    if (!preview) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [preview]);

  const items = cart?.items || [];
  const count = useMemo(() => cartCount(items), [items]);
  const total = cart?.total ?? "0";
  const busy = quoteStage !== "idle";
  const highTotal = Boolean(preview?.high_total_approval_required);
  const highStep = approval.stage === "high_total";
  const expiresAt = preview ? Date.parse(preview.confirmation_expires_at) : NaN;
  const remaining = Number.isFinite(expiresAt) ? expiresAt - now : null;
  const expired = Boolean(preview) && remaining !== null && remaining <= 0;

  let actionLabel = "Confirm & place order";
  if (approval.pending) actionLabel = highStep ? "Approving & placing…" : highTotal ? "Confirming…" : "Placing order…";
  else if (highStep) actionLabel = "Approve total & place order";
  else if (highTotal) actionLabel = "Confirm order";

  async function changeQuantity(line, nextQuantity) {
    if (pendingDish || busy) return;
    const dishId = line.dish_id;
    setPendingDish(dishId);
    setNotice(null);
    try {
      const result = nextQuantity <= 0
        ? await removeCartItem(token, dishId)
        : await setCartItemQuantity(token, dishId, nextQuantity);
      const next = normalizeCart(result);
      const hadPreview = Boolean(preview);
      setCart(next);
      setPreview(null);
      setApproval(emptyApproval());
      if (hadPreview) {
        setNotice({ type: "info", message: "Cart updated. Preview the order again to approve the new total." });
      }
      loadDishDetails(next.items.map((item) => item.dish_id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setNotice({
        type: "error",
        message: error instanceof ApiError ? error.message : "Couldn't update your cart. Try again.",
      });
    } finally {
      setPendingDish(null);
    }
  }

  async function refreshCart() {
    if (refreshing || busy || pendingDish) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const result = await fetchCart(token);
      const next = normalizeCart(result);
      const changed = next.version !== cart?.version
        || JSON.stringify(next.items) !== JSON.stringify(cart?.items || []);
      setCart(next);
      if (changed && preview) {
        setPreview(null);
        setApproval(emptyApproval());
        setNotice({ type: "info", message: "Cart refreshed. Preview the order again before approving." });
      }
      loadDishDetails(next.items.map((item) => item.dish_id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        setCart(EMPTY_CART);
        setPreview(null);
        setApproval(emptyApproval());
        return;
      }
      setNotice({
        type: "error",
        message: error instanceof ApiError ? error.message : "Couldn't refresh your cart. Try again.",
      });
    } finally {
      setRefreshing(false);
    }
  }

  async function runPreview() {
    if (busy || pendingDish) return;
    setQuoteStage("previewing");
    setNotice(null);
    setPreview(null);
    setApproval(emptyApproval());
    setTrackError("");
    try {
      const result = await requestPreview(token);
      setPreview(result);
      setNow(Date.now());
      loadDishDetails((result.items || []).map((item) => item.dish_id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setNotice({
        type: "error",
        message: error instanceof ApiError ? error.message : "Couldn't prepare the order preview. Try again.",
      });
    } finally {
      setQuoteStage("idle");
    }
  }

  async function approveAndPlace() {
    if (!preview || approval.pending || approval.dead || busy) return;
    const previewExpiry = Date.parse(preview.confirmation_expires_at);
    if (Number.isFinite(previewExpiry) && previewExpiry <= Date.now()) {
      setNow(Date.now());
      return;
    }
    const orderId = preview.id;
    const confirmationToken = preview.confirmation_token;
    const needsExtraApproval = Boolean(preview.high_total_approval_required);
    const isHighStep = approval.stage === "high_total";

    setQuoteStage("approving");
    setApproval((previous) => ({ ...previous, pending: true, error: "" }));
    try {
      if (isHighStep) {
        await requestHighTotalApproval(token, orderId, confirmationToken);
      } else if (needsExtraApproval) {
        await requestConfirm(token, orderId, confirmationToken);
        setApproval((previous) => ({
          ...previous, stage: "high_total", pending: false, error: "", dead: false,
        }));
        return;
      } else {
        await requestConfirm(token, orderId, confirmationToken);
      }

      const placed = await requestPlacement(token, orderId, confirmationToken);
      setOrder(placed);
      setPreview(null);
      setCart(EMPTY_CART);
      setApproval(emptyApproval());
      setNotice(null);
      setTrackError("");
      loadDishDetails((placed.items || []).map((item) => item.dish_id));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      const code = error instanceof ApiError ? error.code : "";
      const message = error instanceof ApiError ? error.message : "Couldn't place the order. Try again.";
      setApproval((previous) => ({
        ...previous,
        pending: false,
        error: message,
        dead: previous.dead || DEAD_PREVIEW_CODES.has(code),
      }));
    } finally {
      setQuoteStage("idle");
    }
  }

  async function refreshTracking() {
    if (!order || tracking) return;
    setTracking(true);
    setTrackError("");
    try {
      const latest = await requestTrack(token, order.id);
      setOrder(latest);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSessionExpired();
        return;
      }
      setTrackError(error instanceof ApiError ? error.message : "Couldn't refresh the order status. Try again.");
    } finally {
      setTracking(false);
    }
  }

  const activeStep = order ? 3 : preview ? 2 : 0;
  const headerProps = { account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut };
  const footerProps = { homeHref, chatHref, restaurantsHref, cartHref, ordersHref };

  return (
    <div className="restaurants-page cart-page">
      <a className="skip-link" href="#main">Skip to content</a>
      <CartHeader {...headerProps} />

      {pageStatus === "loading" && (
        <>
          <CartHero activeStep={0} orderPlaced={false} count={0} total={0} />
          <main id="main" className="shell cart-main" aria-busy="true">
            <p className="sr-only" role="status">Loading your cart…</p>
            <div className="cart-card cart-skeleton">
              <span className="cart-skel-line is-title" />
              <span className="cart-skel-row" />
              <span className="cart-skel-row" />
              <span className="cart-skel-row" />
            </div>
            <div className="checkout-card cart-skeleton">
              <span className="cart-skel-line is-title" />
              <span className="cart-skel-line is-total" />
              <span className="cart-skel-cta" />
            </div>
          </main>
        </>
      )}

      {pageStatus === "error" && !order && (
        <>
          <CartHero activeStep={0} orderPlaced={false} count={0} total={0} />
          <main id="main" className="shell cart-main cart-main-single">
            <div className="cart-fatal" role="alert">
              <span className="cart-fatal-icon"><AlertCircle size={26} aria-hidden="true" /></span>
              <h2>Couldn't load your cart</h2>
              <p>{loadError || "Check your connection and try again."}</p>
              <div className="cart-empty-actions">
                <button type="button" className="button button-dark" onClick={() => setReloadKey((value) => value + 1)}>
                  <RefreshCw size={16} aria-hidden="true" /> Try again
                </button>
                <a className="text-button cart-text-link" href={restaurantsHref}>Browse restaurants</a>
              </div>
            </div>
          </main>
        </>
      )}

      {pageStatus === "ready" && order && (
        <>
          <CartHero activeStep={3} orderPlaced count={0} total={order.total} />
          <main id="main" className="shell cart-main cart-main-single">
            <OrderPlaced
              order={order}
              details={details}
              chatHref={chatHref}
              restaurantsHref={restaurantsHref}
              ordersHref={ordersHref}
              tracking={tracking}
              trackError={trackError}
              onTrack={refreshTracking}
            />
          </main>
        </>
      )}

      {pageStatus === "ready" && !order && (
        <>
          <CartHero activeStep={activeStep} orderPlaced={false} count={count} total={total} />
          <main id="main" className="shell cart-main">
            <section className="cart-card" aria-labelledby="cart-heading">
              <header className="cart-card-head">
                <div className="cart-card-title">
                  <h2 id="cart-heading">Your cart</h2>
                  <span className="cart-count-pill">
                    {count === 0 ? "Empty" : `${count} ${count === 1 ? "item" : "items"}`}
                  </span>
                </div>
                <button
                  type="button"
                  className="cart-icon-btn"
                  onClick={refreshCart}
                  disabled={refreshing || busy || Boolean(pendingDish)}
                  aria-label="Refresh cart"
                  title="Refresh cart"
                >
                  <RefreshCw className={refreshing ? "cart-spin" : ""} size={17} aria-hidden="true" />
                </button>
              </header>

              {notice && (
                <div className="cart-notice-wrap">
                  <CartNotice notice={notice} onDismiss={() => setNotice(null)} />
                </div>
              )}

              {items.length === 0 ? (
                <EmptyCart restaurantsHref={restaurantsHref} chatHref={chatHref} />
              ) : (
                <>
                  <ul className="cart-lines">
                    {items.map((line) => (
                      <CartLine
                        key={line.dish_id}
                        line={line}
                        dish={details[line.dish_id]}
                        pending={pendingDish === line.dish_id}
                        disabled={busy || Boolean(pendingDish)}
                        onQuantity={changeQuantity}
                      />
                    ))}
                  </ul>
                  <footer className="cart-card-foot">
                    <a href={restaurantsHref}><ArrowLeft size={15} aria-hidden="true" /> Add more dishes</a>
                    <a href={`${chatHref}?prompt=${encodeURIComponent("Help me tweak my cart.")}`}>Ask Genie to tweak it</a>
                  </footer>
                </>
              )}
            </section>

            <aside className="checkout-card" aria-label="Order summary and approval">
              {preview ? (
                <PreviewPanel
                  preview={preview}
                  details={details}
                  approval={approval}
                  expired={expired}
                  remaining={remaining}
                  quoteStage={quoteStage}
                  highTotal={highTotal}
                  highStep={highStep}
                  actionLabel={actionLabel}
                  onApprove={approveAndPlace}
                  onPreviewAgain={runPreview}
                />
              ) : (
                <SummaryPanel
                  count={count}
                  total={total}
                  profile={profile}
                  busy={busy}
                  pendingDish={pendingDish}
                  previewing={quoteStage === "previewing"}
                  onPreview={runPreview}
                />
              )}
            </aside>
          </main>
        </>
      )}

      <CartFooter {...footerProps} />
    </div>
  );
}
