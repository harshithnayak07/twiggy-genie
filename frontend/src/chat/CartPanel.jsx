import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertCircle, ArrowRight, LoaderCircle, RefreshCw, ShieldCheck, ShoppingBag, UtensilsCrossed, X,
} from "lucide-react";
import { dishPhoto, formatMoney } from "./format.js";

function CartThumb({ name }) {
  const photo = dishPhoto(name);
  return (
    <span className="cart-thumb">
      {photo ? (
        <img src={`${import.meta.env.BASE_URL}food/${photo}.webp`} alt="" width="44" height="44" loading="lazy" decoding="async" />
      ) : (
        <UtensilsCrossed size={18} aria-hidden="true" />
      )}
    </span>
  );
}

export function CartPanel({
  cart, catalog, loading, refreshing, error, onRefresh, onClose, dialogTitle = false, cartHref,
}) {
  const items = cart?.items || [];
  const count = items.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const title = dialogTitle
    ? <Dialog.Title asChild><p>Your cart</p></Dialog.Title>
    : <p>Your cart</p>;

  return (
    <div className="cart-panel">
      <header className="cart-head">
        <div className="cart-title">
          {title}
          <span className="cart-count">{count === 0 ? "Empty" : `${count} ${count === 1 ? "item" : "items"}`}</span>
        </div>
        <div className="cart-head-actions">
          <button
            type="button"
            className="icon-button"
            onClick={onRefresh}
            aria-label="Refresh cart"
            title="Refresh cart"
            disabled={refreshing}
          >
            <RefreshCw className={refreshing ? "spin" : ""} size={16} aria-hidden="true" />
          </button>
          {onClose && (
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close cart">
              <X size={19} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div className="cart-body">
        {loading && items.length === 0 ? (
          <div className="cart-state" role="status">
            <LoaderCircle className="spin" size={22} aria-hidden="true" />
            <p>Loading your cart…</p>
          </div>
        ) : error && items.length === 0 ? (
          <div className="cart-state cart-error" role="alert">
            <AlertCircle size={22} aria-hidden="true" />
            <p>{error}</p>
            <button type="button" className="text-button cart-retry" onClick={onRefresh}>Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="cart-state cart-empty">
            <span className="cart-empty-icon"><ShoppingBag size={24} aria-hidden="true" /></span>
            <p><strong>Your cart is empty.</strong></p>
            <p>Ask Genie to add a dish and it will appear here.</p>
          </div>
        ) : (
          <ul className="cart-items">
            {items.map((line) => {
              const name = catalog[line.dish_id]?.name || `Dish ${line.dish_id}`;
              return (
                <li key={line.dish_id} className="cart-item">
                  <CartThumb name={name} />
                  <span className="cart-item-copy">
                    <strong>{name}</strong>
                    <small>{formatMoney(line.unit_price)} × {line.quantity}</small>
                  </span>
                  <strong className="cart-line-total">{formatMoney(Number(line.unit_price) * line.quantity)}</strong>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {items.length > 0 && (
        <footer className="cart-foot">
          <div className="cart-total" aria-live="polite">
            <span>Total</span>
            <strong>{formatMoney(cart.total)}</strong>
          </div>
          <p className="cart-hint">
            <ShieldCheck size={14} aria-hidden="true" />
            You approve every order before it is placed.
          </p>
          {cartHref && (
            <a className="button button-dark cart-checkout-link" href={cartHref}>
              Review & checkout <ArrowRight size={16} aria-hidden="true" />
            </a>
          )}
        </footer>
      )}
    </div>
  );
}
