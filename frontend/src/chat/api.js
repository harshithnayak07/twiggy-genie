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
  422: "Check your request and try again.",
  429: "Too many requests. Wait a moment and try again.",
  503: "The service is unavailable right now. Try again shortly.",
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
      typeof detail.message === "string" && detail.message ? detail.message : fallbackMessages[response.status] || "Something went wrong.",
    );
  }
  return new ApiError(
    response.status,
    "request_failed",
    typeof detail === "string" && detail ? detail : fallbackMessages[response.status] || "Something went wrong. Try again.",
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

export function createConversation(token, signal) {
  return request(token, "/api/genie/conversations", { method: "POST", signal });
}

export function getConversation(token, conversationId, signal) {
  return request(token, `/api/genie/conversations/${conversationId}`, { signal });
}

export function getCart(token, signal) {
  return request(token, "/api/cart", { signal });
}

export function getProfile(token, signal) {
  return request(token, "/api/profile", { signal });
}

export function sendApproval(token, conversationId, payload, signal) {
  return request(token, `/api/genie/conversations/${conversationId}/approval`, { method: "POST", body: payload, signal });
}

function findBoundary(text) {
  const match = /\r?\n\r?\n/.exec(text);
  return match ? { index: match.index, length: match[0].length } : null;
}

function parseBlock(block) {
  let event = "message";
  const data = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") event = value;
    if (field === "data") data.push(value);
  }
  if (!data.length) return null;
  try {
    return { event, payload: JSON.parse(data.join("\n")) };
  } catch {
    return null;
  }
}

export async function streamMessage({ token, conversationId, message, signal, onEvent }) {
  let response;
  try {
    response = await fetch(`/api/genie/conversations/${conversationId}/messages?stream=true`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message }),
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Couldn't reach Genie. Check your connection and try again.");
  }

  if (!response.ok) throw await errorFromResponse(response);
  if (!response.body) throw new ApiError(0, "stream_unavailable", "This browser can't stream replies. Try a current browser.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal = false;

  function dispatch(block) {
    const parsed = parseBlock(block);
    if (!parsed) return;
    if (parsed.event === "done" || parsed.event === "error") terminal = true;
    onEvent(parsed.event, parsed.payload);
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = findBoundary(buffer);
      while (boundary) {
        dispatch(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary.length);
        boundary = findBoundary(buffer);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) dispatch(buffer);
  } finally {
    reader.releaseLock();
  }

  return { terminal };
}
