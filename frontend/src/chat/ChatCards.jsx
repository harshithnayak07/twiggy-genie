import React, { useEffect, useState } from "react";
import {
  AlertCircle, Bike, CheckCircle2, ChevronRight, CircleX, Clock, Flame, LoaderCircle, Package, Plus,
  Receipt, ShieldCheck, Star, Store, Timer, UtensilsCrossed,
} from "lucide-react";
import {
  dietLabels, dishPhoto, formatMoney, formatTimeLeft, priceBand, statusLabel, vegKind,
} from "./format.js";

function foodUrl(file) {
  return `${import.meta.env.BASE_URL}food/${file}.webp`;
}

function DishThumb({ name, className = "" }) {
  const photo = dishPhoto(name);
  return (
    <span className={`dish-thumb ${className}`.trim()}>
      {photo ? (
        <img src={foodUrl(photo)} alt="" width="64" height="64" loading="lazy" decoding="async" />
      ) : (
        <UtensilsCrossed size={20} aria-hidden="true" />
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

function ratingText(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : "New";
}

export function RestaurantCards({ restaurants, onPrompt, disabled }) {
  if (!restaurants.length) return null;
  return (
    <div className="restaurant-grid">
      {restaurants.map((restaurant) => (
        <button
          key={restaurant.id}
          type="button"
          className="restaurant-card"
          disabled={disabled}
          aria-label={`Ask Genie for the menu at ${restaurant.name}`}
          onClick={() => onPrompt(`Show me the menu at ${restaurant.name} (${restaurant.id}).`)}
        >
          <span className="restaurant-icon"><Store size={18} aria-hidden="true" /></span>
          <span className="restaurant-copy">
            <strong>{restaurant.name}</strong>
            <small>{restaurant.cuisine} · {restaurant.city} · {priceBand(restaurant.price_band)}</small>
          </span>
          <span className="rating-chip"><Star size={12} fill="currentColor" aria-hidden="true" /> {ratingText(restaurant.rating)}</span>
          <ChevronRight className="card-chevron" size={16} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export function MenuCards({ menu, onPrompt, disabled }) {
  if (!menu || !menu.dishes.length) return null;
  const restaurantName = menu.restaurant?.name;
  return (
    <div className="menu-cards">
      <div className="menu-head">
        <span>{restaurantName ? `${restaurantName} menu` : "Menu"}</span>
        <span>{menu.total > menu.dishes.length ? `${menu.dishes.length} of ${menu.total} dishes` : `${menu.total} ${menu.total === 1 ? "dish" : "dishes"}`}</span>
      </div>
      <div className="menu-list">
        {menu.dishes.map((dish) => {
          const details = [`★ ${ratingText(dish.rating)}`];
          if (dish.eta_minutes != null) details.push(`${dish.eta_minutes} min`);
          return (
            <button
              key={dish.id}
              type="button"
              className="menu-card"
              disabled={disabled}
              aria-label={`Ask Genie to add ${dish.name} to your cart`}
              onClick={() => onPrompt(`Add ${dish.name} (${dish.id})${restaurantName ? ` from ${restaurantName}` : ""} to my cart.`)}
            >
              <DishThumb name={dish.name} />
              <span className="menu-copy">
                <span className="menu-name"><DietMark vegType={dish.veg_type} /><strong>{dish.name}</strong></span>
                <small>
                  {details.join(" · ")}
                  {dish.spice_level > 0 && <span className="spice"><Flame size={12} aria-hidden="true" /> {dish.spice_level}/5</span>}
                </small>
              </span>
              <span className="menu-side">
                <strong>{formatMoney(dish.price)}</strong>
                <span className="menu-add"><Plus size={15} aria-hidden="true" /></span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OrderLines({ items, catalog }) {
  if (!Array.isArray(items) || !items.length) return null;
  return (
    <ul className="order-lines">
      {items.map((item) => (
        <li key={item.dish_id}>
          <span><b>{item.quantity} ×</b> {catalog[item.dish_id]?.name || `Dish ${item.dish_id}`}</span>
          <span>{formatMoney(Number(item.unit_price) * item.quantity)}</span>
        </li>
      ))}
    </ul>
  );
}

export function OrderCard({ kind, order, catalog }) {
  const status = order.status || (kind === "cancel_order" ? "cancelled" : "confirmed");
  const title = kind === "place_order" ? "Order placed" : kind === "cancel_order" ? "Order cancelled" : "Order status";
  const active = ["confirmed", "preparing", "out_for_delivery"].includes(status);
  const StatusIcon = status === "cancelled" ? CircleX : kind === "track_order" ? Bike : Package;

  return (
    <section className={`order-card is-${status}`} aria-label={title}>
      <header className="order-head">
        <span className="order-icon"><StatusIcon size={18} aria-hidden="true" /></span>
        <div className="order-title">
          <span>{title}</span>
          <small>Order #{String(order.id || "").slice(0, 8)}</small>
        </div>
        <span className={`status-badge is-${status}`}>{statusLabel(status)}</span>
      </header>
      <div className="order-summary">
        <div>
          <small>Total</small>
          <strong>{formatMoney(order.total)}</strong>
        </div>
        <div className="order-eta">
          <small>{active ? "Estimated delivery" : status === "delivered" ? "Delivered" : "Delivery"}</small>
          <strong>{active && order.eta_minutes != null ? `${order.eta_minutes} min` : status === "delivered" ? "Completed" : "Not scheduled"}</strong>
        </div>
      </div>
      <OrderLines items={order.items} catalog={catalog} />
    </section>
  );
}

export function ApprovalCard({ approval, quote, catalog, onApprove, busy = false }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const expiresAt = Date.parse(approval.expiresAt);
  const remaining = Number.isFinite(expiresAt) ? expiresAt - now : null;
  const expired = remaining !== null && remaining <= 0;
  const locked = expired || approval.dead;
  const pending = approval.pending;
  const isHighStep = approval.stage === "high_total";
  const buttonLabel = isHighStep
    ? (pending ? "Placing order…" : "Approve total & place order")
    : approval.highTotal
      ? (pending ? "Confirming…" : "Confirm order")
      : (pending ? "Placing order…" : "Confirm & place order");

  return (
    <section className="approval-card" aria-label="Order preview">
      <header className="approval-head">
        <span className="approval-icon"><Receipt size={18} aria-hidden="true" /></span>
        <div className="approval-title">
          <span>Order preview</span>
          <small>{isHighStep ? "Step 2 of 2 · High total" : approval.highTotal ? "Step 1 of 2 · Confirm order" : "Review before placing"}</small>
        </div>
        <strong className="approval-total">{formatMoney(quote?.total ?? 0)}</strong>
      </header>

      <OrderLines items={quote?.items} catalog={catalog} />

      <dl className="approval-meta">
        <div>
          <dt><Clock size={14} aria-hidden="true" /> Estimated delivery</dt>
          <dd>{quote?.eta_minutes != null ? `${quote.eta_minutes} min` : "Calculated on confirm"}</dd>
        </div>
        <div>
          <dt><Timer size={14} aria-hidden="true" /> Preview expires</dt>
          <dd className={expired ? "is-expired" : ""}>
            {expired ? "Expired" : remaining !== null ? `in ${formatTimeLeft(remaining)}` : "Shortly"}
          </dd>
        </div>
      </dl>

      {approval.highTotal && !locked && (
        <p className="approval-note">
          <ShieldCheck size={15} aria-hidden="true" />
          {isHighStep
            ? "Approve the total above ₹2,000 to place the order."
            : "Orders above ₹2,000 need a second approval after this one."}
        </p>
      )}

      {approval.error && (
        <p className="approval-error" role="alert">
          <AlertCircle size={15} aria-hidden="true" /> {approval.error}
        </p>
      )}

      {locked ? (
        <p className="approval-locked">
          {expired ? "This preview expired." : "This preview can no longer be used."} Ask Genie to preview the cart again to continue.
        </p>
      ) : (
        <button type="button" className="button button-lime approval-confirm" disabled={pending || busy} onClick={() => onApprove(approval.stage)}>
          {pending ? <LoaderCircle className="spin" size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}
          {buttonLabel}
        </button>
      )}
    </section>
  );
}

export function preferenceLabels(profile) {
  if (!profile) return [];
  const values = [];
  if (profile.diet) values.push(dietLabels[profile.diet] || profile.diet);
  if (Array.isArray(profile.allergens) && profile.allergens.length) {
    const shown = profile.allergens.slice(0, 3).join(", ");
    const extra = profile.allergens.length > 3 ? ` +${profile.allergens.length - 3}` : "";
    values.push(`No ${shown}${extra}`);
  }
  if (profile.city) values.push(profile.city);
  if (profile.budget != null) values.push(`Budget ${formatMoney(profile.budget)}`);
  return values;
}
