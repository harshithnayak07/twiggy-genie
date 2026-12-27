const toolNames = {
  search_restaurants: ["Search restaurants", "Searching restaurants"],
  get_menu: ["Check menus", "Checking the menu"],
  add_to_cart: ["Update cart", "Updating the cart"],
  view_cart: ["View cart", "Checking the cart"],
  preview_order: ["Preview order", "Preparing the order preview"],
  place_order: ["Place order", "Placing the order"],
  track_order: ["Track order", "Tracking the order"],
  cancel_order: ["Cancel order", "Cancelling the order"],
};

export const dietLabels = {
  veg: "Vegetarian",
  nonveg: "Non-veg",
  jain: "Jain",
  egg: "Egg",
  eggetarian: "Eggetarian",
};

export function toolLabel(name) {
  const pair = toolNames[name];
  if (pair) return { label: pair[0], active: pair[1] };
  const words = String(name || "tool").replace(/_/g, " ");
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return { label, active: label };
}

export function formatMoney(value) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "₹0";
  return `₹${amount.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatEta(minutes) {
  if (minutes == null) return null;
  return `${minutes} min`;
}

export function formatTimeLeft(milliseconds) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function statusLabel(status) {
  const labels = {
    confirmed: "Confirmed",
    preparing: "Preparing",
    out_for_delivery: "Out for delivery",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  return labels[status] || (status ? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ") : "Updated");
}

export function listCount(result, key) {
  const list = Array.isArray(result?.[key]) ? result[key] : [];
  return list.length + (Number(result?.[`${key}_omitted`]) || 0);
}

export function errorMessage(result) {
  const error = result?.error;
  if (error && typeof error === "object" && typeof error.message === "string") return error.message;
  return "Could not complete this step.";
}

export function toolSummary(name, ok, result) {
  if (!ok) return errorMessage(result);
  if (!result || typeof result !== "object") return "Done";
  if (name === "search_restaurants") {
    const count = listCount(result, "restaurants");
    return count ? `${count} ${count === 1 ? "restaurant" : "restaurants"} found` : "No restaurants matched";
  }
  if (name === "get_menu") {
    const dishes = listCount(result, "dishes");
    const restaurant = result.restaurant?.name;
    return `${restaurant ? `${restaurant} · ` : ""}${dishes} ${dishes === 1 ? "dish" : "dishes"}`;
  }
  if (name === "add_to_cart" || name === "view_cart") {
    const items = (result.items || []).reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
    return `Cart total ${formatMoney(result.total)} · ${items} ${items === 1 ? "item" : "items"}`;
  }
  if (name === "preview_order") {
    const eta = formatEta(result.eta_minutes);
    return `${formatMoney(result.total)}${eta ? ` · ${eta}` : ""} · expiring preview`;
  }
  if (name === "place_order") return `Order placed · ${formatMoney(result.total)}`;
  if (name === "track_order") {
    const eta = result.status === "out_for_delivery" || result.status === "preparing" || result.status === "confirmed"
      ? formatEta(result.eta_minutes)
      : null;
    return `${statusLabel(result.status)} · ${formatMoney(result.total)}${eta ? ` · ${eta}` : ""}`;
  }
  if (name === "cancel_order") return `${statusLabel(result.status || "cancelled")} · ${formatMoney(result.total)}`;
  return "Done";
}

export function dishPhoto(name) {
  const text = String(name || "").toLowerCase();
  if (/dosa|uttapam|idli|vada|pongal/.test(text)) return "dosa";
  if (/burger|fries/.test(text)) return "burger";
  if (/momo|dumpling/.test(text)) return "momos";
  if (/biryani|pulao|rice/.test(text)) return "biryani";
  if (/brownie|sundae|ice cream|dessert|gulab|jamun|halwa|kheer|cake|sweet|laddu|ladoo|kulfi|payasam/.test(text)) return "dessert";
  return null;
}

export function vegKind(vegType) {
  const value = String(vegType || "").toLowerCase();
  if (value === "veg" || value === "jain") return "veg";
  if (value === "egg") return "egg";
  return "nonveg";
}

export function priceBand(level) {
  const count = Math.min(4, Math.max(1, Number(level) || 1));
  return "₹".repeat(count);
}

export function dietText(diet) {
  if (diet === "nonveg") return "non-veg";
  if (diet === "veg" || diet === "jain" || diet === "egg" || diet === "eggetarian") return diet;
  return "veg";
}
