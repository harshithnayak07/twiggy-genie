import React from "react";
import { ArrowUpRight, Clock, MapPin, Star, UtensilsCrossed } from "lucide-react";
import { cuisineTheme, formatHours, monogram, priceBandInfo, ratingText } from "./options.js";

export function RestaurantCard({ restaurant, menuHref }) {
  const open = Boolean(restaurant.is_open);
  const price = priceBandInfo(restaurant.price_band);

  return (
    <article className={`restaurant-tile${open ? "" : " is-closed"}`}>
      <div className={`tile-cover theme-${cuisineTheme(restaurant.cuisine)}`}>
        <div className="cover-top">
          <span className="cover-cuisine">{restaurant.cuisine}</span>
          <span className={`open-badge${open ? "" : " is-closed"}`}>
            <span aria-hidden="true" />
            {open ? "Open now" : "Closed"}
          </span>
        </div>
        <div className="cover-bottom">
          <span className="cover-mark" aria-hidden="true">{monogram(restaurant.name)}</span>
          <span className="cover-rating" aria-label={`Rated ${ratingText(restaurant.rating)} out of 5`}>
            <Star size={13} fill="currentColor" aria-hidden="true" />
            {ratingText(restaurant.rating)}
          </span>
        </div>
      </div>

      <div className="tile-body">
        <div>
          <h3>{restaurant.name}</h3>
          <p className="tile-place">
            <MapPin size={14} aria-hidden="true" />
            <span>{restaurant.city}</span>
            <span aria-hidden="true">·</span>
            <span>{price.symbol} {price.label}</span>
          </p>
        </div>
        <p className="tile-hours">
          <Clock size={14} aria-hidden="true" />
          <span>{formatHours(restaurant.open_hours)}</span>
        </p>
        <a className="restaurant-cta" href={menuHref} aria-label={`View the menu at ${restaurant.name}`}>
          <span>
            <UtensilsCrossed size={15} aria-hidden="true" />
            View menu
          </span>
          <ArrowUpRight size={17} aria-hidden="true" />
        </a>
      </div>
    </article>
  );
}

export function RestaurantSkeletons({ count = 6 }) {
  return (
    <div className="restaurants-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="restaurant-tile restaurant-skeleton" key={index}>
          <div className="tile-cover skeleton-cover" />
          <div className="tile-body">
            <span className="skeleton-line is-title" />
            <span className="skeleton-line is-short" />
            <span className="skeleton-line is-tiny" />
            <span className="skeleton-cta" />
          </div>
        </div>
      ))}
    </div>
  );
}
