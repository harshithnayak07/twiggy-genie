import React from "react";
import { ChevronDown, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { CITIES, CUISINES, ETAS, PRICE_BANDS, RATINGS } from "./options.js";

function Chip({ active, children, onClick, label }) {
  return (
    <button
      type="button"
      className="filter-chip"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function FilterPanel({
  filters, onChange, onClear, canClear, activeCount, hasLocation, open, onCloseMobile,
}) {
  function set(key, value) {
    onChange({ ...filters, [key]: value });
  }

  return (
    <aside
      className={`filters-panel${open ? " is-open" : ""}`}
      id="restaurant-filters"
      aria-label="Restaurant filters"
    >
      <div className="filters-head">
        <h2>
          <SlidersHorizontal size={17} aria-hidden="true" />
          Filters
          {activeCount > 0 && <span className="filters-count" aria-label={`${activeCount} active`}>{activeCount}</span>}
        </h2>
        <button type="button" className="filters-close" aria-label="Close filters" onClick={onCloseMobile}>
          <X size={19} aria-hidden="true" />
        </button>
      </div>

      <div className="filter-group">
        <label className="filter-label" htmlFor="filter-city">City</label>
        <div className="select-wrap">
          <select
            id="filter-city"
            className="filter-select"
            value={filters.city}
            onChange={(event) => set("city", event.target.value)}
          >
            <option value="">All cities</option>
            {CITIES.map((city) => <option key={city} value={city}>{city}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </div>
      </div>

      <fieldset className="filter-group">
        <legend className="filter-label">Cuisine</legend>
        <div className="chip-row">
          <Chip active={!filters.cuisine} onClick={() => set("cuisine", "")}>All</Chip>
          {CUISINES.map((cuisine) => (
            <Chip
              key={cuisine}
              active={filters.cuisine === cuisine}
              onClick={() => set("cuisine", filters.cuisine === cuisine ? "" : cuisine)}
            >
              {cuisine}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="filter-group">
        <legend className="filter-label">Price</legend>
        <div className="chip-row chip-row-price">
          <Chip active={!filters.maxPrice} onClick={() => set("maxPrice", "")}>Any</Chip>
          {PRICE_BANDS.map((band) => (
            <Chip
              key={band.value}
              active={filters.maxPrice === String(band.value)}
              label={`Up to ${band.symbol}, ${band.label}`}
              onClick={() => set("maxPrice", filters.maxPrice === String(band.value) ? "" : String(band.value))}
            >
              {band.symbol}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="filter-group">
        <legend className="filter-label">Rating</legend>
        <div className="chip-row">
          <Chip active={!filters.minRating} onClick={() => set("minRating", "")}>Any</Chip>
          {RATINGS.map((rating) => (
            <Chip
              key={rating}
              active={filters.minRating === String(rating)}
              label={`${rating.toFixed(1)} and above`}
              onClick={() => set("minRating", filters.minRating === String(rating) ? "" : String(rating))}
            >
              {rating.toFixed(1)}+
            </Chip>
          ))}
        </div>
      </fieldset>

      {hasLocation && (
        <div className="filter-group">
          <label className="filter-label" htmlFor="filter-eta">Delivery time</label>
          <div className="select-wrap">
            <select
              id="filter-eta"
              className="filter-select"
              value={filters.maxEta}
              onChange={(event) => set("maxEta", event.target.value)}
            >
              <option value="">Any time</option>
              {ETAS.map((minutes) => <option key={minutes} value={String(minutes)}>Within {minutes} min</option>)}
            </select>
            <ChevronDown size={16} aria-hidden="true" />
          </div>
        </div>
      )}

      <div className="filter-group filter-group-switch">
        <label className="filter-switch">
          <input
            type="checkbox"
            checked={filters.openOnly}
            onChange={(event) => set("openOnly", event.target.checked)}
          />
          <span className="switch-track" aria-hidden="true"><span /></span>
          <span className="switch-copy">
            <strong>Open now</strong>
            <small>Hide closed restaurants</small>
          </span>
        </label>
      </div>

      <button type="button" className="filters-clear" onClick={onClear} disabled={!canClear}>
        <RotateCcw size={15} aria-hidden="true" />
        Clear all filters
      </button>

      <div className="filter-mobile-actions">
        <button type="button" className="button button-dark" onClick={onCloseMobile}>Show results</button>
      </div>
    </aside>
  );
}
