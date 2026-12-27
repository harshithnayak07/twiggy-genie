export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const fallbackMessages = {
  401: "Your session has expired. Sign in again to continue.",
  404: "We couldn't find what you asked for.",
  409: "That action isn't available right now. Refresh and try again.",
  422: "Check your order and try again.",
  429: "Too many requests. Wait a moment and try again.",
  503: "Checkout is unavailable right now. Try again shortly.",
};

async function errorFromResponse(response) {
  let detail = null;
  try {
    detail = (await response.json())?.detail;
  } catch {
    detail = null;
  }
  if (detail && typeof detail === "object") {
    return new ApiError(
      response.status,
      typeof detail.code === "string" ? detail.code : "request_failed",
      typeof detail.message === "string" && detail.message
        ? detail.message
        : fallbackMessages[response.status] || "Something went wrong.",
    );
  }
  return new ApiError(
    response.status,
    "request_failed",
    typeof detail === "string" && detail
      ? detail
      : fallbackMessages[response.status] || "Something went wrong. Try again.",
  );
}

async function request(token, path, { method = "GET", body, signal } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Couldn't reach the kitchen. Check your connection and try again.");
  }
  if (!response.ok) throw await errorFromResponse(response);
  if (response.status === 204) return null;
  return response.json();
}

export function getCart(token, signal) {
  return request(token, "/api/cart", { signal });
}

export function getProfile(token, signal) {
  return request(token, "/api/profile", { signal });
}

export function getDish(token, dishId, signal) {
  return request(token, `/api/dishes/${encodeURIComponent(dishId)}`, { signal });
}

export function setCartItemQuantity(token, dishId, quantity, signal) {
  return request(token, `/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "PATCH",
    body: { quantity },
    signal,
  });
}

export function removeCartItem(token, dishId, signal) {
  return request(token, `/api/cart/items/${encodeURIComponent(dishId)}`, {
    method: "DELETE",
    signal,
  });
}

export function previewOrder(token, signal) {
  return request(token, "/api/orders/preview", { method: "POST", signal });
}

export function confirmOrder(token, orderId, confirmationToken, signal) {
  return request(token, `/api/orders/${encodeURIComponent(orderId)}/confirm`, {
    method: "POST",
    body: { confirmation_token: confirmationToken, approved: true },
    signal,
  });
}

export function approveHighTotal(token, orderId, confirmationToken, signal) {
  return request(token, `/api/orders/${encodeURIComponent(orderId)}/approve-high-total`, {
    method: "POST",
    body: { confirmation_token: confirmationToken, approved: true },
    signal,
  });
}

export function placeOrder(token, orderId, confirmationToken, signal) {
  return request(token, `/api/orders/${encodeURIComponent(orderId)}/place`, {
    method: "POST",
    body: { confirmation_token: confirmationToken },
    signal,
  });
}

export function listOrders(token, signal) {
  return request(token, "/api/orders", { signal });
}

export function trackOrder(token, orderId, signal) {
  return request(token, `/api/orders/${encodeURIComponent(orderId)}`, { signal });
}

export function cancelOrder(token, orderId, signal) {
  return request(token, `/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST", signal });
}
