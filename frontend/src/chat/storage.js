const CHATS_KEY = "twiggy.chats.v1";
const DISHES_KEY = "twiggy.dishes.v1";
const MAX_CHATS = 30;
const MAX_DISHES = 600;

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function titleFromText(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 56 ? `${clean.slice(0, 55)}…` : clean;
}

function scopedKey(base, owner) {
  return `${base}:${String(owner || "guest").trim().toLowerCase()}`;
}

export function readChats(owner) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(scopedKey(CHATS_KEY, owner)) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((chat) => chat && isUuid(chat.id) && typeof chat.title === "string" && typeof chat.updatedAt === "number")
      .map((chat) => ({ id: chat.id, title: chat.title.slice(0, 80), updatedAt: chat.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CHATS);
  } catch {
    return [];
  }
}

export function saveChats(owner, chats) {
  try {
    window.localStorage.setItem(scopedKey(CHATS_KEY, owner), JSON.stringify(chats.slice(0, MAX_CHATS)));
  } catch {
    // Recents are a convenience; chat still works when storage is blocked.
  }
}

export function readDishCache(owner) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(scopedKey(DISHES_KEY, owner)) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const clean = {};
    for (const [id, dish] of Object.entries(raw)) {
      if (/^D\d{4}$/.test(id) && dish && typeof dish.name === "string" && typeof dish.price === "number") {
        clean[id] = { name: dish.name, price: dish.price, veg: typeof dish.veg === "string" ? dish.veg : null };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveDishCache(owner, catalog) {
  try {
    const entries = Object.entries(catalog);
    const trimmed = entries.length > MAX_DISHES ? Object.fromEntries(entries.slice(entries.length - MAX_DISHES)) : catalog;
    window.localStorage.setItem(scopedKey(DISHES_KEY, owner), JSON.stringify(trimmed));
  } catch {
    // Catalog names are cached for display only.
  }
}
