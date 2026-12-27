export const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
];

export const PRICE_BANDS = [
  { value: 1, symbol: "₹", label: "Budget" },
  { value: 2, symbol: "₹₹", label: "Mid-range" },
  { value: 3, symbol: "₹₹₹", label: "Premium" },
  { value: 4, symbol: "₹₹₹₹", label: "Fine dining" },
];

export const RATINGS = [4.0, 4.3, 4.5];
export const ETAS = [30, 45, 60];

export const DEFAULT_FILTERS = {
  q: "",
  city: "",
  cuisine: "",
  minRating: "",
  maxPrice: "",
  maxEta: "",
  openOnly: true,
};

const cuisineThemes = {
  biryani: "biryani",
  chinese: "chinese",
  desserts: "desserts",
  healthy: "healthy",
  "north indian": "north-indian",
  seafood: "seafood",
  "south indian": "south-indian",
  "street food": "street-food",
};

export function cuisineTheme(cuisine) {
  return cuisineThemes[String(cuisine || "").trim().toLowerCase()] || "default";
}

export function priceBandInfo(value) {
  const band = Number(value);
  return PRICE_BANDS.find((item) => item.value === band) || { value: 1, symbol: "₹", label: "Budget" };
}

export function ratingText(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : "New";
}

export function monogram(name) {
  const words = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "TG";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function formatHours(hours) {
  return String(hours || "").replace("-", "–");
}

function optionNumber(value, options) {
  const number = Number(value);
  return options.includes(number) ? String(number) : "";
}

export function filtersFromSearch(search) {
  const params = new URLSearchParams(search);
  const q = (params.get("q") || "").trim().slice(0, 120);
  const city = CITIES.find((item) => item.toLowerCase() === (params.get("city") || "").toLowerCase()) || "";
  const cuisine = CUISINES.find((item) => item.toLowerCase() === (params.get("cuisine") || "").toLowerCase()) || "";
  const price = optionNumber(params.get("price"), PRICE_BANDS.map((band) => band.value));
  const eta = optionNumber(params.get("eta"), ETAS);
  return {
    q,
    city,
    cuisine,
    minRating: optionNumber(params.get("rating"), RATINGS),
    maxPrice: price,
    maxEta: eta,
    openOnly: params.get("open") !== "0",
  };
}

export function filtersToSearch(filters) {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.city) params.set("city", filters.city);
  if (filters.cuisine) params.set("cuisine", filters.cuisine);
  if (!filters.openOnly) params.set("open", "0");
  if (filters.minRating) params.set("rating", filters.minRating);
  if (filters.maxPrice) params.set("price", filters.maxPrice);
  if (filters.maxEta) params.set("eta", filters.maxEta);
  return params.toString();
}

export function filtersToApiParams(filters, query) {
  const params = new URLSearchParams();
  const text = query.trim();
  if (text) params.set("q", text);
  if (filters.city) params.set("city", filters.city);
  if (filters.cuisine) params.set("cuisine", filters.cuisine);
  params.set("open_only", filters.openOnly ? "true" : "false");
  if (filters.minRating) params.set("min_rating", filters.minRating);
  if (filters.maxPrice) params.set("max_price_band", filters.maxPrice);
  if (filters.maxEta) params.set("max_eta_minutes", filters.maxEta);
  return params;
}

export function countPanelFilters(filters) {
  return [filters.city, filters.cuisine, filters.minRating, filters.maxPrice, filters.maxEta, !filters.openOnly]
    .filter(Boolean)
    .length;
}
