const STORAGE_KEY = "twiggy.session";

export function isTokenExpired(token) {
  try {
    const payload = token.split(".")[1];
    if (!payload) return false;
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    const claims = JSON.parse(atob(padded));
    return typeof claims.exp === "number" && claims.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

export function readSession() {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (!value || typeof value.email !== "string" || typeof value.token !== "string" || !value.token) return null;
    if (isTokenExpired(value.token)) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { email: value.email, token: value.token };
  } catch {
    return null;
  }
}

export function writeSession(account) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ email: account.email, token: account.token }));
  } catch {
    // Storage can be unavailable in private windows. The session still works for this tab.
  }
}

export function clearSession() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
