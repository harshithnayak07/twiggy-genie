import React, { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/bricolage-grotesque/wght.css";
import "@fontsource-variable/dm-sans/wght.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import { LandingPage } from "./landing/LandingPage.jsx";
import { RegisterPage } from "./account/RegisterPage.jsx";
import { LoginPage } from "./account/LoginPage.jsx";
import { ChatPage } from "./chat/ChatPage.jsx";
import { RestaurantsPage } from "./restaurants/RestaurantsPage.jsx";
import { MenuPage } from "./menu/MenuPage.jsx";
import { CartPage } from "./cart/CartPage.jsx";
import { OrdersPage } from "./orders/OrdersPage.jsx";
import { clearSession, readSession, writeSession } from "./auth/session.js";
import "./landing/landing.css";
import "./account/account.css";
import "./chat/chat.css";
import "./restaurants/restaurants.css";
import "./menu/menu.css";
import "./cart/cart.css";
import "./orders/orders.css";

const homeHref = import.meta.env.BASE_URL;
const base = homeHref.replace(/\/$/, "");
const registerHref = `${base}/register`;
const loginHref = `${base}/login`;
const chatHref = `${base}/chat`;
const restaurantsHref = `${base}/restaurants`;
const cartHref = `${base}/cart`;
const ordersHref = `${base}/orders`;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const restaurantIdPattern = /^R[0-9]{3}$/i;

const titles = {
  register: "Create an account | Twiggy Genie",
  login: "Sign in | Twiggy Genie",
  chat: "Genie | Twiggy Genie",
  restaurants: "Restaurants | Twiggy Genie",
  menu: "Menu | Twiggy Genie",
  cart: "Cart & checkout | Twiggy Genie",
  orders: "My orders | Twiggy Genie",
  home: "Twiggy Genie",
};

function isSignedInDestination(target) {
  return target.startsWith(chatHref) || target.startsWith(restaurantsHref) || target.startsWith(cartHref)
    || target.startsWith(ordersHref);
}

function pageFromLocation() {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === chatHref) return { page: "chat", chatId: null };
  if (path.startsWith(`${chatHref}/`)) {
    const rest = path.slice(chatHref.length + 1);
    return { page: "chat", chatId: uuidPattern.test(rest) ? rest : null };
  }
  if (path === restaurantsHref) return { page: "restaurants" };
  if (path === cartHref) return { page: "cart" };
  if (path === ordersHref) return { page: "orders" };
  if (path.startsWith(`${restaurantsHref}/`)) {
    const rest = path.slice(restaurantsHref.length + 1);
    if (restaurantIdPattern.test(rest)) return { page: "menu", restaurantId: rest.toUpperCase() };
    return { page: "restaurants" };
  }
  if (path === registerHref) return { page: "register" };
  if (path === loginHref) return { page: "login" };
  if (new URLSearchParams(window.location.search).get("signin") === "1") return { page: "login" };
  return { page: "home" };
}

function App() {
  const [session, setSession] = useState(readSession);
  const [route, setRoute] = useState(pageFromLocation);
  const [afterAuth, setAfterAuth] = useState(chatHref);
  const signedIn = Boolean(session?.token);

  let page = route.page;
  if ((page === "chat" || page === "restaurants" || page === "menu" || page === "cart" || page === "orders") && !signedIn) page = "login";
  if ((page === "login" || page === "register") && signedIn) page = "chat";

  useEffect(() => {
    document.title = titles[page];
    if (route.page === "login" && new URLSearchParams(window.location.search).has("signin")) {
      window.history.replaceState(null, "", loginHref);
    }
  }, [page, route.page]);

  useEffect(() => {
    function handlePopState() {
      setRoute(pageFromLocation());
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if ((route.page !== "chat" && route.page !== "restaurants" && route.page !== "menu" && route.page !== "cart" && route.page !== "orders") || signedIn) return;
    const target = window.location.pathname + window.location.search;
    if (isSignedInDestination(target)) setAfterAuth(target);
    window.history.replaceState(null, "", loginHref);
  }, [route.page, signedIn]);

  useEffect(() => {
    if (!signedIn || (route.page !== "login" && route.page !== "register")) return;
    window.history.replaceState(null, "", chatHref);
    setRoute({ page: "chat", chatId: null });
  }, [signedIn, route.page]);

  const finishAuthentication = useCallback((nextAccount) => {
    const destination = isSignedInDestination(afterAuth) ? afterAuth : chatHref;
    writeSession(nextAccount);
    setSession(nextAccount);
    setAfterAuth(chatHref);
    window.history.replaceState(null, "", destination);
    setRoute(pageFromLocation());
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [afterAuth]);

  const updateAccount = useCallback((nextAccount) => {
    if (nextAccount) writeSession(nextAccount);
    else clearSession();
    setSession(nextAccount);
  }, []);

  const signOut = useCallback(() => {
    clearSession();
    setSession(null);
    window.history.replaceState(null, "", homeHref);
    setRoute({ page: "home" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);

  const handleSessionExpired = useCallback(() => {
    const target = window.location.pathname + window.location.search;
    const current = isSignedInDestination(target) ? target : chatHref;
    clearSession();
    setSession(null);
    setAfterAuth(current);
    window.history.replaceState(null, "", loginHref);
    setRoute({ page: "login" });
  }, []);

  if (page === "register") {
    return <RegisterPage homeHref={homeHref} loginHref={loginHref} onAuthenticated={finishAuthentication} />;
  }

  if (page === "login") {
    return <LoginPage homeHref={homeHref} registerHref={registerHref} onAuthenticated={finishAuthentication} />;
  }

  if (page === "chat" && session) {
    return (
      <ChatPage
        key={`${route.chatId || "new"}-${session.email}`}
        account={session}
        homeHref={homeHref}
        chatHref={chatHref}
        restaurantsHref={restaurantsHref}
        cartHref={cartHref}
        ordersHref={ordersHref}
        initialChatId={route.chatId}
        onSignOut={signOut}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (page === "menu" && session && route.restaurantId) {
    return (
      <MenuPage
        key={`${route.restaurantId}-${session.email}`}
        account={session}
        restaurantId={route.restaurantId}
        homeHref={homeHref}
        chatHref={chatHref}
        restaurantsHref={restaurantsHref}
        cartHref={cartHref}
        ordersHref={ordersHref}
        onSignOut={signOut}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (page === "cart" && session) {
    return (
      <CartPage
        key={session.email}
        account={session}
        homeHref={homeHref}
        chatHref={chatHref}
        restaurantsHref={restaurantsHref}
        cartHref={cartHref}
        ordersHref={ordersHref}
        onSignOut={signOut}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (page === "orders" && session) {
    return (
      <OrdersPage
        key={session.email}
        account={session}
        homeHref={homeHref}
        chatHref={chatHref}
        restaurantsHref={restaurantsHref}
        cartHref={cartHref}
        ordersHref={ordersHref}
        onSignOut={signOut}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (page === "restaurants" && session) {
    return (
      <RestaurantsPage
        key={session.email}
        account={session}
        homeHref={homeHref}
        chatHref={chatHref}
        restaurantsHref={restaurantsHref}
        cartHref={cartHref}
        ordersHref={ordersHref}
        onSignOut={signOut}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  return (
    <LandingPage
      account={session}
      setAccount={updateAccount}
      registerHref={registerHref}
      loginHref={loginHref}
      chatHref={chatHref}
      restaurantsHref={restaurantsHref}
    />
  );
}

createRoot(document.getElementById("root")).render(<App />);
