export const MENU_DIETS = [
  { value: "", label: "All" },
  { value: "veg", label: "Veg" },
  { value: "eggetarian", label: "Egg" },
  { value: "nonveg", label: "Non-veg" },
  { value: "jain", label: "Jain" },
];

export const MENU_ALLERGENS = [
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nut" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
];

export const MENU_PRICE_CAPS = [
  { value: "", label: "Any price" },
  { value: "250", label: "Under ₹250" },
  { value: "350", label: "Under ₹350" },
  { value: "500", label: "Under ₹500" },
];

export const MENU_SORTS = [
  { value: "recommended", label: "Recommended" },
  { value: "rating", label: "Top rated" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
];

export const DEFAULT_MENU_FILTERS = {
  q: "",
  diet: "",
  allergens: [],
  maxPrice: "",
  sort: "recommended",
};

const knownAllergens = new Set(MENU_ALLERGENS.map((item) => item.value));

export function allergenLabel(value) {
  const match = MENU_ALLERGENS.find((item) => item.value === value);
  if (match) return match.label;
  const words = String(value || "").replace(/_/g, " ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Allergen";
}

export function profileDietLabel(diet) {
  if (diet === "veg") return "Vegetarian";
  if (diet === "nonveg") return "Non-veg";
  if (diet === "jain") return "Jain";
  if (diet === "eggetarian") return "Eggetarian";
  return "";
}

export function dietAllowedForProfile(diet, profileDiet) {
  if (!profileDiet || profileDiet === "nonveg") return true;
  if (profileDiet === "veg") return ["", "veg", "jain"].includes(diet);
  if (profileDiet === "jain") return ["", "jain"].includes(diet);
  if (profileDiet === "eggetarian") return ["", "veg", "eggetarian"].includes(diet);
  return true;
}

function cleanAllergen(value) {
  const text = String(value || "").trim().toLowerCase();
  return /^[a-z][a-z0-9_ -]{0,59}$/.test(text) ? text : "";
}

export function menuFiltersFromSearch(search) {
  const params = new URLSearchParams(search);
  const q = (params.get("q") || "").trim().slice(0, 120);
  const rawDiet = (params.get("diet") || "").toLowerCase();
  const diet = MENU_DIETS.some((item) => item.value === rawDiet) ? rawDiet : "";
  const rawPrice = params.get("price") || "";
  const maxPrice = MENU_PRICE_CAPS.some((item) => item.value === rawPrice) ? rawPrice : "";
  const rawSort = (params.get("sort") || "").toLowerCase();
  const sort = MENU_SORTS.some((item) => item.value === rawSort) ? rawSort : "recommended";
  const allergens = [...new Set(
    params.getAll("avoid").flatMap((value) => value.split(",")).map(cleanAllergen).filter(Boolean),
  )];

  return { q, diet, allergens, maxPrice, sort };
}

export function menuFiltersToSearch(filters) {
  const params = new URLSearchParams();
  const text = filters.q.trim();
  if (text) params.set("q", text);
  if (filters.diet) params.set("diet", filters.diet);
  for (const allergen of filters.allergens) params.append("avoid", allergen);
  if (filters.maxPrice) params.set("price", filters.maxPrice);
  if (filters.sort && filters.sort !== "recommended") params.set("sort", filters.sort);
  return params.toString();
}

export function menuFiltersToApiParams(filters, query) {
  const params = new URLSearchParams();
  const text = query.trim();
  if (text) params.set("q", text);
  if (filters.diet) params.set("diet", filters.diet);
  for (const allergen of filters.allergens) params.append("exclude_allergens", allergen);
  if (filters.maxPrice) params.set("max_price", filters.maxPrice);
  return params;
}

export function isKnownAllergen(value) {
  return knownAllergens.has(value);
}
