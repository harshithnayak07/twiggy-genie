let sequence = 0;

export function newMessageId(prefix = "m") {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence}`;
}

export const CART_TOOLS = new Set(["add_to_cart", "view_cart", "place_order"]);
export const ORDER_TOOLS = ["place_order", "track_order", "cancel_order"];

export function historyToMessages(records) {
  const messages = [];
  let draft = null;

  function openDraft() {
    if (!draft) {
      draft = { id: newMessageId("h"), role: "assistant", text: "", tools: [], status: "done" };
    }
    return draft;
  }

  for (const record of Array.isArray(records) ? records : []) {
    if (!record || typeof record !== "object") continue;
    if (record.role === "user") {
      if (draft) {
        messages.push(draft);
        draft = null;
      }
      messages.push({ id: newMessageId("h"), role: "user", text: String(record.text || "") });
    } else if (record.role === "tool") {
      const current = openDraft();
      current.tools.push({
        name: String(record.name || "tool"),
        ok: Boolean(record.ok),
        result: record.result && typeof record.result === "object" ? record.result : {},
      });
    } else if (record.role === "assistant") {
      const current = openDraft();
      current.text = String(record.text || "");
      messages.push(current);
      draft = null;
    }
  }
  if (draft) messages.push(draft);
  return messages;
}

export function dishesFromTools(tools) {
  const dishes = [];
  for (const tool of tools || []) {
    if (tool?.ok && tool.name === "get_menu" && Array.isArray(tool.result?.dishes)) {
      for (const dish of tool.result.dishes) {
        if (dish && typeof dish.id === "string" && typeof dish.name === "string") dishes.push(dish);
      }
    }
  }
  return dishes;
}

export function mergeCatalog(current, dishes) {
  if (!dishes.length) return current;
  let changed = false;
  const next = { ...current };
  for (const dish of dishes) {
    const price = Number(dish.price);
    if (!/^D\d{4}$/.test(dish.id) || typeof dish.name !== "string" || !Number.isFinite(price)) continue;
    const veg = typeof dish.veg_type === "string" ? dish.veg_type : null;
    const previous = next[dish.id];
    if (!previous || previous.name !== dish.name || previous.price !== price || previous.veg !== veg) {
      next[dish.id] = { name: dish.name, price, veg };
      changed = true;
    }
  }
  return changed ? next : current;
}

function lastMatch(tools, predicate) {
  for (let index = tools.length - 1; index >= 0; index -= 1) {
    const tool = tools[index];
    if (tool?.ok && tool.result && !tool.result.error && predicate(tool)) return tool;
  }
  return null;
}

export function turnCards(tools) {
  const list = Array.isArray(tools) ? tools : [];
  const search = lastMatch(list, (tool) => tool.name === "search_restaurants" && Array.isArray(tool.result.restaurants) && tool.result.restaurants.length > 0);
  const menu = lastMatch(list, (tool) => tool.name === "get_menu" && Array.isArray(tool.result.dishes) && tool.result.dishes.length > 0);
  const order = lastMatch(list, (tool) => ORDER_TOOLS.includes(tool.name));

  const restaurants = search
    ? search.result.restaurants.slice(0, 4).map((restaurant) => ({
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        rating: restaurant.rating,
        price_band: restaurant.price_band,
      }))
    : [];
  const menuData = menu
    ? {
        restaurant: menu.result.restaurant,
        dishes: menu.result.dishes.slice(0, 4),
        total: menu.result.dishes.length + (Number(menu.result.dishes_omitted) || 0),
      }
    : null;
  const orderData = order ? { tool: order.name, order: order.result } : null;

  return { restaurants, menu: menuData, order: orderData };
}

export function latestQuote(tools) {
  const list = Array.isArray(tools) ? tools : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const tool = list[index];
    if (tool?.name === "preview_order" && tool.ok && tool.result && !tool.result.error) return tool.result;
  }
  return null;
}
