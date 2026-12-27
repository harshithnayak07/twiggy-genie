import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, ChevronDown, Clock, Flame, IndianRupee, Info, Leaf,
  LoaderCircle, LogOut, MapPin, Minus, Plus, RefreshCw, Search, SearchX, ShieldCheck, ShoppingBag,
  SlidersHorizontal, Star, Trash2, UtensilsCrossed, X,
} from "lucide-react";
import { Brand } from "../components/Brand.jsx";
import { dishPhoto, formatMoney, vegKind } from "../chat/format.js";
import {
  ApiError, addCartItem, getCart, getMenu, getProfile, removeCartItem, setCartItemQuantity,
} from "../restaurants/api.js";
import { cuisineTheme, formatHours, monogram, priceBandInfo, ratingText } from "../restaurants/options.js";
import {
  DEFAULT_MENU_FILTERS, MENU_ALLERGENS, MENU_DIETS, MENU_PRICE_CAPS, MENU_SORTS,
  allergenLabel, dietAllowedForProfile, menuFiltersFromSearch, menuFiltersToApiParams,
  menuFiltersToSearch, profileDietLabel,
} from "./menuOptions.js";

const foodBase = `${import.meta.env.BASE_URL}food`;
const EMPTY_CART = { id: null, version: 0, items: [], total: "0" };

function normalizeCart(result) {
  return {
    id: result?.id || null,
    version: Number(result?.version) || 0,
    items: Array.isArray(result?.items) ? result.items : [],
    total: result?.total ?? "0",
  };
}

function errorDetails(error, fallback) {
  if (error instanceof ApiError) {
    return { code: error.code, status: error.status, message: error.message };
  }
  return { code: "request_failed", status: 0, message: fallback };
}

function sortDishes(dishes, sort) {
  const list = [...dishes];
  if (sort === "rating") list.sort((a, b) => Number(b.rating) - Number(a.rating));
  if (sort === "price-asc") list.sort((a, b) => Number(a.price) - Number(b.price));
  if (sort === "price-desc") list.sort((a, b) => Number(b.price) - Number(a.price));
  return list;
}

function DietMark({ vegType, jainFriendly }) {
  const kind = vegKind(vegType);
  let label = kind === "veg" ? "Vegetarian" : kind === "egg" ? "Contains egg" : "Non-vegetarian";
  if (kind === "veg" && jainFriendly) label = "Vegetarian, Jain friendly";
  return (
    <span className={`diet-mark is-${kind}`} role="img" aria-label={label} title={label}>
      <span />
    </span>
  );
}

function DishThumb({ dish }) {
  const photo = dishPhoto(dish.name);
  const kind = vegKind(dish.veg_type);
  if (photo) {
    return (
      <span className="menu-dish-thumb has-photo">
        <img src={`${foodBase}/${photo}.webp`} alt="" width="68" height="68" loading="lazy" decoding="async" />
      </span>
    );
  }
  return (
    <span className={`menu-dish-thumb is-mark is-${kind}`} aria-hidden="true">
      {monogram(dish.name)}
    </span>
  );
}

function DishCard({ dish, quantity, pending, busy, canOrder, onAdd, onQuantity }) {
  const allergens = Array.isArray(dish.allergens) ? dish.allergens : [];
  const jainFriendly = Boolean(dish.jain_friendly);
  const timeText = dish.eta_minutes != null ? `${dish.eta_minutes} min to you` : `${dish.prep_minutes} min prep`;

  return (
    <article className={`menu-dish-card${quantity > 0 ? " is-in-cart" : ""}${pending ? " is-pending" : ""}`} aria-busy={pending || undefined}>
      <div className="menu-dish-head">
        <DishThumb dish={dish} />
        <div className="menu-dish-title">
          <div className="menu-dish-name">
            <DietMark vegType={dish.veg_type} jainFriendly={jainFriendly} />
            <h3>{dish.name}</h3>
          </div>
          <p className="menu-dish-rating">
            <Star size={13} fill="currentColor" aria-hidden="true" />
            <span>{ratingText(dish.rating)}</span>
            <span aria-hidden="true">·</span>
            <Flame size={13} aria-hidden="true" />
            <span>Spice {dish.spice_level}/5</span>
          </p>
        </div>
        <p className="menu-dish-price">
          <strong>{formatMoney(dish.price)}</strong>
          <small>per plate</small>
        </p>
      </div>

      <div className="menu-dish-tags">
        {jainFriendly && (
          <span className="menu-tag is-jain"><Leaf size={12} aria-hidden="true" /> Jain friendly</span>
        )}
        {allergens.map((allergen) => (
          <span key={allergen} className="menu-tag is-allergen">Contains {allergenLabel(allergen)}</span>
        ))}
        {allergens.length === 0 && (
          <span className="menu-tag is-clear"><Check size={12} aria-hidden="true" /> No listed allergens</span>
        )}
      </div>

      <div className="menu-dish-foot">
        <span className="menu-dish-time">
          <Clock size={14} aria-hidden="true" />
          {timeText}
        </span>
        {quantity > 0 ? (
          <div className="menu-qty" role="group" aria-label={`Quantity for ${dish.name}`}>
            <button
              type="button"
              onClick={() => onQuantity(dish, quantity - 1)}
              disabled={busy}
              aria-label={quantity <= 1 ? `Remove ${dish.name} from cart` : `Decrease ${dish.name} quantity`}
              title={quantity <= 1 ? "Remove from cart" : "Decrease quantity"}
            >
              {pending ? <LoaderCircle className="restaurants-spin" size={15} aria-hidden="true" /> : quantity <= 1 ? <Trash2 size={15} aria-hidden="true" /> : <Minus size={15} aria-hidden="true" />}
            </button>
            <span aria-live="polite" aria-label={`${quantity} in cart`}>{quantity}</span>
            <button
              type="button"
              onClick={() => onQuantity(dish, quantity + 1)}
              disabled={busy || quantity >= 100 || !canOrder}
              aria-label={`Add one more ${dish.name}`}
              title={canOrder ? "Add one more" : "Restaurant is closed"}
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="menu-add-btn"
            onClick={() => onAdd(dish)}
            disabled={busy || !canOrder}
            aria-label={canOrder ? `Add ${dish.name} to cart` : `${dish.name} is unavailable while the restaurant is closed`}
          >
            {pending ? <LoaderCircle className="restaurants-spin" size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            <span>{canOrder ? "Add" : "Closed"}</span>
          </button>
        )}
      </div>
    </article>
  );
}

function DishSkeletons({ count = 6 }) {
  return (
    <div className="menu-dish-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="menu-dish-card menu-dish-skeleton" key={index}>
          <div className="menu-dish-head">
            <span className="skeleton-line menu-skel-thumb" />
            <div className="menu-dish-title">
              <span className="skeleton-line is-title" />
              <span className="skeleton-line is-short" />
            </div>
          </div>
          <span className="skeleton-line is-tiny" />
          <span className="skeleton-cta" />
        </div>
      ))}
    </div>
  );
}

function MenuCart({
  cart, loading, refreshing, error, pendingDish, dishById, onQuantity, onRefresh, onClose,
  dialogTitle = false, chatHref, cartHref,
}) {
  const items = cart?.items || [];
  const count = items.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const title = dialogTitle
    ? <Dialog.Title asChild><p>Your cart</p></Dialog.Title>
    : <p>Your cart</p>;
  const continueHref = cartHref || `${chatHref}?prompt=${encodeURIComponent("Review my cart and help me place the order.")}`;

  return (
    <div className="menu-cart-panel">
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
            <RefreshCw className={refreshing ? "restaurants-spin" : ""} size={16} aria-hidden="true" />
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
            <LoaderCircle className="restaurants-spin" size={22} aria-hidden="true" />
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
            <p>Add a dish from the menu and it will show up here.</p>
          </div>
        ) : (
          <>
            {error && (
              <p className="menu-cart-warning" role="alert"><AlertCircle size={15} aria-hidden="true" /> {error}</p>
            )}
            <ul className="menu-cart-items">
              {items.map((line) => {
                const dish = dishById[line.dish_id];
                const name = dish?.name || `Dish ${line.dish_id}`;
                const photo = dishPhoto(name);
                const unitPrice = Number(line.unit_price);
                const linePending = pendingDish === line.dish_id;
                const busy = Boolean(pendingDish);
                return (
                  <li key={line.dish_id} className={`menu-cart-item${linePending ? " is-pending" : ""}`} aria-busy={linePending || undefined}>
                    <span className="cart-thumb">
                      {photo ? (
                        <img src={`${foodBase}/${photo}.webp`} alt="" width="44" height="44" loading="lazy" decoding="async" />
                      ) : (
                        <UtensilsCrossed size={18} aria-hidden="true" />
                      )}
                    </span>
                    <div className="menu-cart-copy">
                      <strong>{name}</strong>
                      <small>{formatMoney(unitPrice)} each</small>
                      <div className="menu-qty is-small" role="group" aria-label={`Quantity for ${name}`}>
                        <button
                          type="button"
                          onClick={() => onQuantity({ id: line.dish_id, name }, line.quantity - 1)}
                          disabled={busy}
                          aria-label={line.quantity <= 1 ? `Remove ${name}` : `Decrease ${name} quantity`}
                        >
                          {line.quantity <= 1 ? <Trash2 size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
                        </button>
                        <span>{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() => onQuantity({ id: line.dish_id, name }, line.quantity + 1)}
                          disabled={busy || line.quantity >= 100}
                          aria-label={`Increase ${name} quantity`}
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <strong className="cart-line-total">{formatMoney(unitPrice * line.quantity)}</strong>
                  </li>
                );
              })}
            </ul>
          </>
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
            Review the total and approve every order yourself.
          </p>
          <a className="button button-dark menu-cart-cta" href={continueHref}>
            Review & checkout <ArrowRight size={16} aria-hidden="true" />
          </a>
        </footer>
      )}
    </div>
  );
}

function MenuPageSkeleton() {
  return (
    <div className="shell menu-skeleton" aria-hidden="true">
      <span className="skeleton-line menu-skel-back" />
      <div className="menu-banner-skel" />
      <div className="menu-filterbar-skel" />
      <DishSkeletons count={6} />
    </div>
  );
}

export function MenuPage({
  account, restaurantId, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut, onSessionExpired,
}) {
  const token = account.token;
  const [filters, setFilters] = useState(() => menuFiltersFromSearch(window.location.search));
  const [debouncedQuery, setDebouncedQuery] = useState(filters.q);
  const [profile, setProfile] = useState(null);
  const [baseMenu, setBaseMenu] = useState(null);
  const [menu, setMenu] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [cart, setCart] = useState(null);
  const [cartFlags, setCartFlags] = useState({ loading: true, refreshing: false, error: "" });
  const [pendingDish, setPendingDish] = useState(null);
  const [notice, setNotice] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const searchRef = useRef(null);

  const apiQuery = useMemo(
    () => menuFiltersToApiParams(filters, debouncedQuery).toString(),
    [filters, debouncedQuery],
  );
  const profileAllergens = useMemo(
    () => (Array.isArray(profile?.allergens) ? profile.allergens : []),
    [profile],
  );

  const refreshCart = useCallback(async () => {
    setCartFlags((previous) => ({ ...previous, refreshing: true, error: "" }));
    try {
      const result = await getCart(token);
      setCart(normalizeCart(result));
      setCartFlags({ loading: false, refreshing: false, error: "" });
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status === 404) {
        setCart(EMPTY_CART);
        setCartFlags({ loading: false, refreshing: false, error: "" });
        return;
      }
      if (requestError instanceof ApiError && requestError.status === 401) {
        onSessionExpired();
        return;
      }
      setCartFlags((previous) => ({
        ...previous,
        loading: false,
        refreshing: false,
        error: requestError instanceof ApiError ? requestError.message : "Couldn't load your cart.",
      }));
    }
  }, [token, onSessionExpired]);

  useEffect(() => {
    const next = filters.q.trim();
    if (next === debouncedQuery) return undefined;
    const timer = window.setTimeout(() => setDebouncedQuery(next), 280);
    return () => window.clearTimeout(timer);
  }, [filters.q, debouncedQuery]);

  useEffect(() => {
    const search = menuFiltersToSearch(filters);
    window.history.replaceState(
      window.history.state,
      "",
      `${restaurantsHref}/${restaurantId}${search ? `?${search}` : ""}`,
    );
  }, [filters, restaurantsHref, restaurantId]);

  useEffect(() => {
    const controller = new AbortController();
    getProfile(token, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setProfile(result);
      })
      .catch((requestError) => {
        if (requestError?.name === "AbortError") return;
        if (requestError instanceof ApiError && requestError.status === 401) onSessionExpired();
      });

    getCart(token, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setCart(normalizeCart(result));
        setCartFlags({ loading: false, refreshing: false, error: "" });
      })
      .catch((requestError) => {
        if (requestError?.name === "AbortError") return;
        if (requestError instanceof ApiError && requestError.status === 404) {
          setCart(EMPTY_CART);
          setCartFlags({ loading: false, refreshing: false, error: "" });
          return;
        }
        if (requestError instanceof ApiError && requestError.status === 401) {
          onSessionExpired();
          return;
        }
        setCartFlags({
          loading: false,
          refreshing: false,
          error: requestError instanceof ApiError ? requestError.message : "Couldn't load your cart.",
        });
      });

    return () => controller.abort();
  }, [token, onSessionExpired]);

  useEffect(() => {
    if (!profile) return;
    setFilters((previous) => {
      const missing = profileAllergens.filter((allergen) => !previous.allergens.includes(allergen));
      if (missing.length === 0) return previous;
      return { ...previous, allergens: [...previous.allergens, ...missing] };
    });
  }, [profile, profileAllergens]);

  useEffect(() => {
    if (!profile) return;
    if (!dietAllowedForProfile(filters.diet, profile.diet)) {
      setFilters((previous) => ({ ...previous, diet: "" }));
    }
  }, [profile, filters.diet]);

  useEffect(() => {
    const controller = new AbortController();
    getMenu(token, restaurantId, new URLSearchParams(), controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setBaseMenu(result);
        if (result?.restaurant?.name) document.title = `${result.restaurant.name} menu | Twiggy Genie`;
      })
      .catch((requestError) => {
        if (requestError?.name === "AbortError") return;
        if (requestError instanceof ApiError && requestError.status === 401) onSessionExpired();
      });
    return () => controller.abort();
  }, [token, restaurantId, reloadKey, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();
    setStatus("loading");
    setError(null);

    getMenu(token, restaurantId, new URLSearchParams(apiQuery), controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setMenu(result);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (controller.signal.aborted || requestError?.name === "AbortError") return;
        if (requestError instanceof ApiError && requestError.status === 401) {
          onSessionExpired();
          return;
        }
        setError(errorDetails(requestError, "Couldn't load this menu. Check your connection and try again."));
        setStatus("error");
      });

    return () => controller.abort();
  }, [token, restaurantId, apiQuery, reloadKey, onSessionExpired]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), notice.type === "error" ? 7000 : 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const restaurant = menu?.restaurant || baseMenu?.restaurant || null;
  const open = Boolean(restaurant?.is_open);
  const dishes = useMemo(() => sortDishes(menu?.dishes || [], filters.sort), [menu, filters.sort]);
  const totalDishes = baseMenu?.dishes?.length ?? null;

  const dishById = useMemo(() => {
    const map = {};
    for (const dish of [...(baseMenu?.dishes || []), ...(menu?.dishes || [])]) map[dish.id] = dish;
    return map;
  }, [baseMenu, menu]);

  const cartQuantities = useMemo(() => {
    const map = {};
    for (const line of cart?.items || []) map[line.dish_id] = Number(line.quantity) || 0;
    return map;
  }, [cart]);

  const cartCount = (cart?.items || []).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const extraAllergens = filters.allergens.filter((allergen) => !profileAllergens.includes(allergen));
  const activeFilterCount = [filters.q.trim(), filters.diet, filters.maxPrice, ...extraAllergens].filter(Boolean).length;
  const hasAnyFilter = activeFilterCount > 0;
  const searchPending = filters.q.trim() !== debouncedQuery.trim();
  const busy = Boolean(pendingDish);

  const profileLimits = useMemo(() => {
    const limits = [];
    if (profile?.diet) limits.push(profileDietLabel(profile.diet));
    if (profileAllergens.length > 0) {
      limits.push(`no ${profileAllergens.map((allergen) => allergenLabel(allergen).toLowerCase()).join(", ")}`);
    }
    if (profile?.budget != null) limits.push(`budget up to ${formatMoney(profile.budget)}`);
    return limits;
  }, [profile, profileAllergens]);

  function handleCartFailure(requestError, fallback) {
    if (requestError instanceof ApiError && requestError.status === 401) {
      onSessionExpired();
      return;
    }
    setNotice({
      type: "error",
      message: requestError instanceof ApiError ? requestError.message : fallback,
    });
  }

  async function addDish(dish) {
    if (busy || !open) return;
    setPendingDish(dish.id);
    setNotice(null);
    try {
      const result = await addCartItem(token, dish.id, 1);
      setCart(normalizeCart(result));
      setCartFlags({ loading: false, refreshing: false, error: "" });
      setNotice({ type: "success", message: `${dish.name} added to your cart.` });
    } catch (requestError) {
      handleCartFailure(requestError, "Couldn't add that dish. Try again.");
    } finally {
      setPendingDish(null);
    }
  }

  async function changeQuantity(dish, nextQuantity) {
    if (busy) return;
    setPendingDish(dish.id);
    setNotice(null);
    try {
      const result = nextQuantity <= 0
        ? await removeCartItem(token, dish.id)
        : await setCartItemQuantity(token, dish.id, nextQuantity);
      setCart(normalizeCart(result));
      setCartFlags({ loading: false, refreshing: false, error: "" });
    } catch (requestError) {
      handleCartFailure(requestError, "Couldn't update your cart. Try again.");
    } finally {
      setPendingDish(null);
    }
  }

  function setFilter(key, value) {
    setFilters((previous) => ({ ...previous, [key]: value }));
  }

  function toggleAllergen(value) {
    if (profileAllergens.includes(value)) return;
    setFilters((previous) => ({
      ...previous,
      allergens: previous.allergens.includes(value)
        ? previous.allergens.filter((item) => item !== value)
        : [...previous.allergens, value],
    }));
  }

  function clearFilters() {
    setFilters((previous) => ({
      ...DEFAULT_MENU_FILTERS,
      sort: previous.sort,
      allergens: [...profileAllergens],
    }));
    setDebouncedQuery("");
  }

  function submitSearch(event) {
    event.preventDefault();
    setDebouncedQuery(filters.q.trim());
  }

  function clearSearch() {
    setFilters((previous) => ({ ...previous, q: "" }));
    setDebouncedQuery("");
    searchRef.current?.focus();
  }

  const initial = (account.email || "?").trim().charAt(0).toUpperCase();
  const showFatal = !restaurant && status === "error";
  const showInitialSkeleton = !restaurant && status !== "error";

  let countText = "Loading dishes…";
  if (status === "error") {
    countText = "Menu unavailable";
  } else if (menu) {
    const shown = dishes.length;
    const total = totalDishes ?? shown;
    if (searchPending || status === "loading") countText = "Updating dishes…";
    else if (hasAnyFilter) countText = `${shown} ${shown === 1 ? "dish" : "dishes"} match · ${total} on the menu`;
    else countText = `${shown} ${shown === 1 ? "dish" : "dishes"} on the menu`;
  }

  const cartProps = {
    cart,
    loading: cartFlags.loading,
    refreshing: cartFlags.refreshing,
    error: cartFlags.error,
    pendingDish,
    dishById,
    onQuantity: changeQuantity,
    onRefresh: refreshCart,
    chatHref,
    cartHref,
  };

  return (
    <div className="restaurants-page menu-page">
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="site-header">
        <div className="shell header-inner restaurants-header-inner">
          <Brand href={homeHref} />
          <nav className="main-nav restaurants-nav menu-nav" aria-label="Main navigation">
            <a href={restaurantsHref} aria-current="page">Restaurants</a>
            <a href={chatHref}>Genie</a>
            <a href={cartHref}>Cart</a>
            <a href={ordersHref}>My orders</a>
          </nav>
          <div className="header-actions restaurants-account menu-account">
            <button
              type="button"
              className="cart-button menu-cart-trigger"
              onClick={() => setCartOpen(true)}
              aria-label={`Open cart${cartCount ? `, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : ""}`}
            >
              <ShoppingBag size={17} aria-hidden="true" />
              <span className="cart-label">Cart</span>
              {cartCount > 0 && <span className="cart-badge">{cartCount}</span>}
            </button>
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

      <main id="main" className="restaurants-main menu-main">
        {showInitialSkeleton && (
          <>
            <p className="sr-only" role="status">Loading menu…</p>
            <MenuPageSkeleton />
          </>
        )}

        {showFatal && (
          <div className="shell menu-fatal">
            <div className="results-state" role="alert">
              <span className="results-state-mark is-error"><AlertCircle size={24} aria-hidden="true" /></span>
              <h3>{error?.code === "restaurant_not_found" ? "Restaurant not found" : "Couldn't load this menu"}</h3>
              <p>
                {error?.code === "restaurant_not_found"
                  ? "We couldn't find a restaurant with that ID. Head back to the directory to pick another kitchen."
                  : error?.message || "Check your connection and try again."}
              </p>
              <div className="state-actions">
                {error?.code !== "restaurant_not_found" && (
                  <button type="button" className="button button-dark" onClick={() => setReloadKey((value) => value + 1)}>
                    <RefreshCw size={16} aria-hidden="true" />
                    Try again
                  </button>
                )}
                <a className="text-button state-link" href={restaurantsHref}>Back to restaurants</a>
              </div>
            </div>
          </div>
        )}

        {restaurant && (
          <>
            <section className="shell menu-hero-wrap" aria-labelledby="menu-title">
              <a className="menu-back" href={restaurantsHref}>
                <ArrowLeft size={16} aria-hidden="true" />
                All restaurants
              </a>
              <div className={`menu-banner theme-${cuisineTheme(restaurant.cuisine)}`}>
                <div className="menu-banner-copy">
                  <div className="menu-banner-tags">
                    <span className="menu-cuisine">{restaurant.cuisine}</span>
                    <span className={`open-badge${open ? "" : " is-closed"}`}>
                      <span aria-hidden="true" />
                      {open ? "Open now" : "Closed"}
                    </span>
                  </div>
                  <h1 id="menu-title">{restaurant.name}</h1>
                  <p className="menu-banner-lede">
                    {restaurant.cuisine} in {restaurant.city}. Pick your favourites, check the prices and
                    build your order.
                  </p>
                  <dl className="menu-facts">
                    <div>
                      <dt><Star size={14} fill="currentColor" aria-hidden="true" /> Rating</dt>
                      <dd>{ratingText(restaurant.rating)} <span>out of 5</span></dd>
                    </div>
                    <div>
                      <dt><MapPin size={14} aria-hidden="true" /> City</dt>
                      <dd>{restaurant.city}</dd>
                    </div>
                    <div>
                      <dt><Clock size={14} aria-hidden="true" /> Hours</dt>
                      <dd>{formatHours(restaurant.open_hours)}</dd>
                    </div>
                    <div>
                      <dt><IndianRupee size={14} aria-hidden="true" /> Price</dt>
                      <dd>{priceBandInfo(restaurant.price_band).symbol} {priceBandInfo(restaurant.price_band).label}</dd>
                    </div>
                  </dl>
                </div>
                <div className="menu-banner-art" aria-hidden="true">
                  <span className="menu-banner-mark">{monogram(restaurant.name)}</span>
                  <span className="menu-banner-count">
                    {totalDishes != null ? `${totalDishes} dishes` : "Full menu"}
                  </span>
                </div>
              </div>
              {!open && (
                <div className="menu-closed-note" role="status">
                  <Info size={17} aria-hidden="true" />
                  <span>
                    <strong>This kitchen is closed right now.</strong> You can browse the menu, but dishes
                    can&apos;t be added until it reopens at {formatHours(restaurant.open_hours)}.
                  </span>
                </div>
              )}
            </section>

            <section className="shell menu-browse" aria-label="Menu filters and dishes">
              <div className="menu-filterbar">
                <div className="menu-search-row">
                  <form className="restaurant-search menu-search" role="search" onSubmit={submitSearch}>
                    <Search size={20} aria-hidden="true" />
                    <label className="sr-only" htmlFor="menu-search">Search this menu by dish name</label>
                    <input
                      ref={searchRef}
                      id="menu-search"
                      type="search"
                      placeholder="Search dishes by name"
                      value={filters.q}
                      maxLength={120}
                      autoComplete="off"
                      enterKeyHint="search"
                      onChange={(event) => setFilter("q", event.target.value.slice(0, 120))}
                    />
                    {searchPending && <LoaderCircle className="restaurants-spin search-spin" size={18} aria-hidden="true" />}
                    {filters.q && (
                      <button type="button" className="search-clear" aria-label="Clear dish search" onClick={clearSearch}>
                        <X size={18} aria-hidden="true" />
                      </button>
                    )}
                  </form>
                  <div className="select-wrap menu-sort">
                    <label className="sr-only" htmlFor="menu-sort">Sort dishes</label>
                    <select
                      id="menu-sort"
                      className="filter-select"
                      value={filters.sort}
                      onChange={(event) => setFilter("sort", event.target.value)}
                    >
                      {MENU_SORTS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </div>
                </div>

                <div className="menu-filter-row">
                  <fieldset className="menu-filter-group">
                    <legend className="menu-filter-label">
                      <SlidersHorizontal size={13} aria-hidden="true" /> Diet
                    </legend>
                    <div className="menu-diet-row">
                      {MENU_DIETS.map((option) => {
                        const allowed = !profile || dietAllowedForProfile(option.value, profile.diet);
                        const active = filters.diet === option.value;
                        let mark = null;
                        if (option.value === "veg") mark = <DietMark vegType="veg" />;
                        if (option.value === "eggetarian") mark = <DietMark vegType="egg" />;
                        if (option.value === "nonveg") mark = <DietMark vegType="nonveg" />;
                        if (option.value === "jain") mark = <Leaf size={14} aria-hidden="true" />;
                        return (
                          <button
                            key={option.value || "all"}
                            type="button"
                            className="menu-diet-chip"
                            aria-pressed={active}
                            disabled={!allowed}
                            title={allowed ? undefined : `Your profile is ${profileDietLabel(profile?.diet).toLowerCase()}`}
                            onClick={() => setFilter("diet", option.value === "" || active ? "" : option.value)}
                          >
                            {mark}
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="menu-filter-group menu-price-group">
                    <label className="menu-filter-label" htmlFor="menu-price">Price per dish</label>
                    <div className="select-wrap">
                      <select
                        id="menu-price"
                        className="filter-select"
                        value={filters.maxPrice}
                        onChange={(event) => setFilter("maxPrice", event.target.value)}
                      >
                        {MENU_PRICE_CAPS.map((option) => (
                          <option key={option.value || "any"} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                      <ChevronDown size={16} aria-hidden="true" />
                    </div>
                  </div>
                </div>

                <fieldset className="menu-filter-group menu-allergen-group">
                  <legend className="menu-filter-label">
                    <ShieldCheck size={14} aria-hidden="true" /> Exclude allergens
                  </legend>
                  <div className="chip-row">
                    {MENU_ALLERGENS.map((option) => {
                      const fixed = profileAllergens.includes(option.value);
                      const active = filters.allergens.includes(option.value);
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className="filter-chip menu-allergen-chip"
                          aria-pressed={active}
                          disabled={fixed}
                          title={fixed ? "Already excluded by your profile" : undefined}
                          onClick={() => toggleAllergen(option.value)}
                        >
                          {active && <Check size={13} aria-hidden="true" />}
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {profileLimits.length > 0 && (
                  <p className="menu-profile-note">
                    <ShieldCheck size={15} aria-hidden="true" />
                    <span>
                      Your profile already filters this menu: <strong>{profileLimits.join(" · ")}</strong>.
                    </span>
                  </p>
                )}
              </div>

              <div className="menu-layout">
                <section className="menu-results" aria-labelledby="menu-dishes-title">
                  <div className="menu-results-head">
                    <div>
                      <h2 id="menu-dishes-title">Pick something <em>delicious.</em></h2>
                      <p className="results-count" role="status" aria-live="polite">{countText}</p>
                    </div>
                    {hasAnyFilter && (
                      <button type="button" className="menu-clear-filters" onClick={clearFilters}>
                        <X size={15} aria-hidden="true" />
                        Clear filters
                        <span>{activeFilterCount}</span>
                      </button>
                    )}
                  </div>

                  {status === "error" && (
                    <div className="results-state" role="alert">
                      <span className="results-state-mark is-error"><AlertCircle size={24} aria-hidden="true" /></span>
                      <h3>Couldn&apos;t load these dishes</h3>
                      <p>{error?.message || "Check your connection and try again."}</p>
                      <div className="state-actions">
                        <button type="button" className="button button-dark" onClick={() => setReloadKey((value) => value + 1)}>
                          <RefreshCw size={16} aria-hidden="true" />
                          Try again
                        </button>
                        {hasAnyFilter && (
                          <button type="button" className="text-button state-link" onClick={clearFilters}>
                            Clear filters
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {status !== "error" && !menu && <DishSkeletons count={6} />}

                  {status !== "error" && menu && dishes.length === 0 && (
                    <div className="results-state">
                      <span className="results-state-mark"><SearchX size={24} aria-hidden="true" /></span>
                      <h3>No dishes match these filters</h3>
                      <p>
                        Try a different dish name, diet or price. Dishes outside your profile&apos;s diet,
                        allergen or budget settings never appear here.
                      </p>
                      <div className="state-actions">
                        <button type="button" className="button button-dark" onClick={clearFilters}>
                          Clear all filters
                        </button>
                      </div>
                    </div>
                  )}

                  {status !== "error" && menu && dishes.length > 0 && (
                    <div className={`menu-dish-grid${status === "loading" && !searchPending ? " is-refreshing" : ""}`}>
                      {dishes.map((dish) => (
                        <DishCard
                          key={dish.id}
                          dish={dish}
                          quantity={cartQuantities[dish.id] || 0}
                          pending={pendingDish === dish.id}
                          busy={busy}
                          canOrder={open}
                          onAdd={addDish}
                          onQuantity={changeQuantity}
                        />
                      ))}
                    </div>
                  )}
                </section>

                <aside className="menu-cart-rail" aria-label="Live cart">
                  <MenuCart {...cartProps} />
                </aside>
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="restaurants-footer">
        <div className="shell restaurants-footer-inner">
          <Brand href={homeHref} />
          <p>Good food, chosen your way.</p>
          <nav aria-label="Footer navigation">
            <a href={restaurantsHref}>All restaurants</a>
            <a href={chatHref}>Ask Genie</a>
            <a href={ordersHref}>My orders</a>
          </nav>
        </div>
      </footer>

      {notice && (
        <div className={`menu-toast is-${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
          {notice.type === "error"
            ? <AlertCircle size={18} aria-hidden="true" />
            : <Check size={18} aria-hidden="true" />}
          <span>{notice.message}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <Dialog.Root open={cartOpen} onOpenChange={setCartOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="chat-overlay" />
          <Dialog.Content
            className="chat-drawer chat-drawer-right menu-cart-drawer"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              event.currentTarget.focus();
            }}
          >
            <MenuCart {...cartProps} dialogTitle onClose={() => setCartOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
