import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle, ArrowUpRight, ChevronDown, LoaderCircle, LogOut, RefreshCw, Search, SearchX,
  SlidersHorizontal, Sparkle, X,
} from "lucide-react";
import { Brand } from "../components/Brand.jsx";
import { ApiError, getProfile, getRestaurants } from "./api.js";
import { FilterPanel } from "./FilterPanel.jsx";
import { RestaurantCard, RestaurantSkeletons } from "./RestaurantCard.jsx";
import {
  DEFAULT_FILTERS, countPanelFilters, filtersFromSearch, filtersToApiParams, filtersToSearch,
} from "./options.js";

const PAGE_SIZE = 12;

function hasDeliveryLocation(profile) {
  if (!profile) return false;
  const hasCity = typeof profile.city === "string" && profile.city.trim().length > 0;
  const hasCoordinates = profile.latitude != null && profile.latitude !== ""
    && profile.longitude != null && profile.longitude !== "";
  return hasCity || hasCoordinates;
}

function pageParams(query, offset) {
  const params = new URLSearchParams(query);
  params.set("limit", String(PAGE_SIZE + 1));
  params.set("offset", String(offset));
  return params;
}

function errorDetails(error) {
  if (error instanceof ApiError) {
    return { code: error.code, status: error.status, message: error.message };
  }
  return { code: "request_failed", status: 0, message: "Couldn’t load restaurants. Try again." };
}

export function RestaurantsPage({
  account, homeHref, chatHref, restaurantsHref, cartHref, ordersHref, onSignOut, onSessionExpired,
}) {
  const token = account.token;
  const [filters, setFilters] = useState(() => filtersFromSearch(window.location.search));
  const [debouncedQuery, setDebouncedQuery] = useState(filters.q);
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const searchRef = useRef(null);
  const generationRef = useRef(0);
  const loadMoreRef = useRef(null);

  const apiQuery = useMemo(
    () => filtersToApiParams(filters, debouncedQuery).toString(),
    [filters, debouncedQuery],
  );
  const activeCount = countPanelFilters(filters);
  const hasLocation = hasDeliveryLocation(profile);
  const searchPending = filters.q.trim() !== debouncedQuery.trim();
  const hasAnyFilter = activeCount > 0 || Boolean(filters.q.trim());

  useEffect(() => {
    const next = filters.q.trim();
    if (next === debouncedQuery) return undefined;
    const timer = window.setTimeout(() => setDebouncedQuery(next), 300);
    return () => window.clearTimeout(timer);
  }, [filters.q, debouncedQuery]);

  useEffect(() => {
    const search = filtersToSearch(filters);
    window.history.replaceState(window.history.state, "", `${restaurantsHref}${search ? `?${search}` : ""}`);
  }, [filters, restaurantsHref]);

  useEffect(() => {
    const controller = new AbortController();
    getProfile(token, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setProfile(result);
        if (!hasDeliveryLocation(result)) {
          setFilters((previous) => (previous.maxEta ? { ...previous, maxEta: "" } : previous));
        }
      })
      .catch((requestError) => {
        if (controller.signal.aborted || requestError?.name === "AbortError") return;
        if (requestError instanceof ApiError && requestError.status === 401) onSessionExpired();
      });
    return () => controller.abort();
  }, [token, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();
    const generation = ++generationRef.current;
    loadMoreRef.current?.abort();
    setItems([]);
    setStatus("loading");
    setError(null);
    setHasMore(false);
    setLoadingMore(false);
    setLoadMoreError("");

    getRestaurants(token, pageParams(apiQuery, 0), controller.signal)
      .then((rows) => {
        if (controller.signal.aborted || generation !== generationRef.current) return;
        const results = Array.isArray(rows) ? rows : [];
        setItems(results.slice(0, PAGE_SIZE));
        setHasMore(results.length > PAGE_SIZE);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (controller.signal.aborted || requestError?.name === "AbortError") return;
        if (generation !== generationRef.current) return;
        if (requestError instanceof ApiError && requestError.status === 401) {
          onSessionExpired();
          return;
        }
        setError(errorDetails(requestError));
        setStatus("error");
      });

    return () => controller.abort();
  }, [token, apiQuery, reloadKey, onSessionExpired]);

  async function loadMore() {
    if (status !== "ready" || loadingMore || !hasMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    loadMoreRef.current?.abort();
    loadMoreRef.current = controller;
    setLoadingMore(true);
    setLoadMoreError("");

    try {
      const rows = await getRestaurants(token, pageParams(apiQuery, items.length), controller.signal);
      if (controller.signal.aborted || generation !== generationRef.current) return;
      const results = Array.isArray(rows) ? rows : [];
      const next = results.slice(0, PAGE_SIZE);
      setItems((previous) => {
        const seen = new Set(previous.map((restaurant) => restaurant.id));
        return [...previous, ...next.filter((restaurant) => !seen.has(restaurant.id))];
      });
      setHasMore(results.length > PAGE_SIZE);
    } catch (requestError) {
      if (controller.signal.aborted || requestError?.name === "AbortError") return;
      if (generation !== generationRef.current) return;
      if (requestError instanceof ApiError && requestError.status === 401) {
        onSessionExpired();
        return;
      }
      setLoadMoreError(requestError instanceof ApiError ? requestError.message : "Couldn’t load more restaurants. Try again.");
    } finally {
      if (generation === generationRef.current) setLoadingMore(false);
    }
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

  function clearAll() {
    setFilters({ ...DEFAULT_FILTERS });
    setDebouncedQuery("");
  }

  const cleanQuery = debouncedQuery.trim();
  const resultsTitle = cleanQuery
    ? `Results for “${cleanQuery}”`
    : filters.city
      ? `Restaurants in ${filters.city}`
      : "Top-rated restaurants";

  let countText = "Searching restaurants…";
  if (status === "ready") {
    if (items.length === 0) countText = "No restaurants found";
    else if (hasMore) countText = `Showing ${items.length} restaurants`;
    else countText = `${items.length} ${items.length === 1 ? "restaurant" : "restaurants"}`;
  } else if (status === "error") {
    countText = "Results unavailable";
  }

  const initial = (account.email || "?").trim().charAt(0).toUpperCase();
  const showEtaReset = error?.code === "delivery_location_required" && Boolean(filters.maxEta);

  return (
    <div className="restaurants-page">
      <a className="skip-link" href="#main">Skip to content</a>

      <header className="site-header">
        <div className="shell header-inner restaurants-header-inner">
          <Brand href={homeHref} />
          <nav className="main-nav restaurants-nav" aria-label="Main navigation">
            <a href={restaurantsHref} aria-current="page">Restaurants</a>
            <a href={chatHref}>Genie</a>
            <a href={cartHref}>Cart</a>
            <a href={ordersHref}>My orders</a>
          </nav>
          <div className="header-actions restaurants-account">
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

      <main id="main" className="restaurants-main">
        <section className="restaurants-hero" aria-labelledby="restaurants-title">
          <div className="shell restaurants-hero-inner">
            <div>
              <p className="eyebrow"><span aria-hidden="true" /> Browse restaurants</p>
              <h1 id="restaurants-title">Find something <em>delicious.</em></h1>
              <p className="restaurants-lede">
                Search kitchens by name, then narrow things down by city, cuisine, price, rating and
                delivery time. When a place catches your eye, Genie can walk you through its menu.
              </p>
            </div>
            <aside className="restaurants-genie" aria-label="Ask Genie">
              <span className="genie-kicker"><Sparkle size={15} fill="currentColor" aria-hidden="true" /> Genie can choose</span>
              <p>Not sure what you’re craving? Tell Genie your budget, diet or mood.</p>
              <a href={chatHref}>Ask Genie <ArrowUpRight size={17} aria-hidden="true" /></a>
            </aside>
          </div>
        </section>

        <section className="shell restaurants-browse" aria-label="Restaurant search and filters">
          <div className="search-row">
            <form className="restaurant-search" role="search" onSubmit={submitSearch}>
              <Search size={20} aria-hidden="true" />
              <label className="sr-only" htmlFor="restaurant-search">Search restaurants by name</label>
              <input
                ref={searchRef}
                id="restaurant-search"
                type="search"
                placeholder="Search by name"
                value={filters.q}
                maxLength={120}
                autoComplete="off"
                enterKeyHint="search"
                onChange={(event) => setFilters((previous) => ({ ...previous, q: event.target.value.slice(0, 120) }))}
              />
              {searchPending && <LoaderCircle className="restaurants-spin search-spin" size={18} aria-hidden="true" />}
              {filters.q && (
                <button type="button" className="search-clear" aria-label="Clear search" onClick={clearSearch}>
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </form>
            <button
              type="button"
              className="filters-toggle"
              aria-expanded={filtersOpen}
              aria-controls="restaurant-filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={17} aria-hidden="true" />
              Filters
              {activeCount > 0 && <span className="filter-count">{activeCount}</span>}
            </button>
          </div>

          <div className={`browse-layout${filtersOpen ? " filters-open" : ""}`}>
            <FilterPanel
              filters={filters}
              onChange={setFilters}
              onClear={clearAll}
              canClear={hasAnyFilter}
              activeCount={activeCount}
              hasLocation={hasLocation}
              open={filtersOpen}
              onCloseMobile={() => setFiltersOpen(false)}
            />

            <section className="directory-results" aria-labelledby="restaurants-results-title">
              <div className="results-head">
                <div>
                  <h2 id="restaurants-results-title">{resultsTitle}</h2>
                  <p className="results-count" role="status" aria-live="polite">{countText}</p>
                </div>
              </div>

              {status === "loading" && (
                <>
                  <p className="sr-only" role="status">Loading restaurants…</p>
                  <RestaurantSkeletons count={6} />
                </>
              )}

              {status === "error" && (
                <div className="results-state" role="alert">
                  <span className="results-state-mark is-error"><AlertCircle size={24} aria-hidden="true" /></span>
                  <h3>Couldn’t load restaurants</h3>
                  <p>{error?.message || "Check your connection and try again."}</p>
                  <div className="state-actions">
                    <button type="button" className="button button-dark" onClick={() => setReloadKey((value) => value + 1)}>
                      <RefreshCw size={16} aria-hidden="true" />
                      Try again
                    </button>
                    {showEtaReset && (
                      <button
                        type="button"
                        className="text-button state-link"
                        onClick={() => setFilters((previous) => ({ ...previous, maxEta: "" }))}
                      >
                        Clear delivery time
                      </button>
                    )}
                  </div>
                </div>
              )}

              {status === "ready" && items.length === 0 && (
                <div className="results-state">
                  <span className="results-state-mark"><SearchX size={24} aria-hidden="true" /></span>
                  <h3>No restaurants match these filters</h3>
                  <p>Try a different name, or loosen a filter or two to see more kitchens.</p>
                  <div className="state-actions">
                    <button type="button" className="button button-dark" onClick={clearAll}>Clear all filters</button>
                  </div>
                </div>
              )}

              {status === "ready" && items.length > 0 && (
                <>
                  <div className="restaurants-grid">
                    {items.map((restaurant) => (
                      <RestaurantCard
                        key={restaurant.id}
                        restaurant={restaurant}
                        menuHref={`${restaurantsHref}/${restaurant.id}`}
                      />
                    ))}
                  </div>
                  <div className="load-more-wrap">
                    {loadMoreError && (
                      <p className="load-more-error" role="alert"><AlertCircle size={16} aria-hidden="true" /> {loadMoreError}</p>
                    )}
                    {hasMore && (
                      <button type="button" className="button load-more" onClick={loadMore} disabled={loadingMore}>
                        {loadingMore ? (
                          <><LoaderCircle className="restaurants-spin" size={17} aria-hidden="true" /> Loading more…</>
                        ) : (
                          <>Show more restaurants <ChevronDown size={17} aria-hidden="true" /></>
                        )}
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </section>
      </main>

      <footer className="restaurants-footer">
        <div className="shell restaurants-footer-inner">
          <Brand href={homeHref} />
          <p>Good food, chosen your way.</p>
          <nav aria-label="Footer navigation">
            <a href={chatHref}>Ask Genie</a>
            <a href={ordersHref}>My orders</a>
            <a href={homeHref}>Home</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
