/**
 * NovaCart - Global configuration
 * ------------------------------------------------------------
 * Central place for settings shared across the frontend.
 * When the Django REST Framework backend is ready, update
 * API.BASE_URL and set API.ENABLED to true. Endpoint paths
 * follow common DRF conventions and can be adjusted later.
 * The shared HTTP client (NovaCartApi) is defined below.
 */
window.NovaCartConfig = Object.freeze({
  APP_NAME: "NovaCart",

  CURRENCY: {
    CODE: "INR",
    LOCALE: "en-IN",
  },

  // Shipping rules used for cart totals (amounts in INR)
  SHIPPING: Object.freeze({
    FREE_THRESHOLD: 999, // orders at or above this ship free
    FEE: 99,
  }),

  // LocalStorage keys (prefixed to avoid collisions)
  STORAGE_KEYS: Object.freeze({
    CART: "novacart_cart",
    AUTH_TOKEN: "novacart_auth_token",
    USER: "novacart_user",
    DEMO_ORDERS: "novacart_demo_orders", // simulated orders (demo mode only)
    LAST_ORDER: "novacart_last_order", // sessionStorage: confirmed order for the confirmation page
  }),

  // Express.js REST API integration
  API: Object.freeze({
    ENABLED: true, // true = use Express.js + SQLite backend API
    BASE_URL:
      window.location.protocol.startsWith("http") && window.location.port === "5000"
        ? `${window.location.origin}/api`
        : "http://127.0.0.1:5000/api",
    ENDPOINTS: Object.freeze({
      PRODUCTS: "/products/",
      PRODUCT_DETAIL: "/products/{id}/",
      CATEGORIES: "/categories/",
      CART: "/cart/",
      CART_SYNC: "/cart/sync/",
      CART_ITEM: "/cart/{id}/",
      ORDERS: "/orders/",
      ORDER_DETAIL: "/orders/{id}/",
      LOGIN: "/auth/login/",
      REGISTER: "/auth/register/",
      LOGOUT: "/auth/logout/",
      CURRENT_USER: "/auth/user/",
      PASSWORD_RESET: "/auth/password/reset/",
      NEWSLETTER: "/newsletter/",
    }),
    TIMEOUT_MS: 15000,
    MAX_PAGES: 50, // safety cap when following paginated list responses
  }),

  // Authentication settings (frontend validation + JWT integration)
  AUTH: Object.freeze({
    // DEMO_MODE only applies while API.ENABLED is false. Demo mode
    // validates forms but never creates accounts, signs anyone in
    // or stores passwords. Real auth always goes through the API.
    DEMO_MODE: true,
    TOKEN_SCHEME: "Bearer", // JWT Bearer token scheme
    PASSWORD_MIN_LENGTH: 8, // matches Django's MinimumLengthValidator
    PASSWORD_MAX_LENGTH: 128,
    LOGIN_REDIRECT: "index.html",
  }),

  // Checkout / orders
  ORDERS: Object.freeze({
    // While API.ENABLED is false, "Place order" creates a clearly
    // labelled simulated order in this browser only. Set false to
    // disable simulation entirely.
    DEMO_MODE: true,
    DEMO_HISTORY_LIMIT: 20,
    COUNTRY: "IN",
    PAYMENT_METHODS: Object.freeze([
      Object.freeze({ id: "cod", label: "Cash on Delivery", available: true,
        description: "Pay in cash or UPI when your order arrives." }),
      Object.freeze({ id: "online", label: "Online Payment", available: false,
        description: "Cards, UPI and net banking. Unavailable until a payment gateway is integrated." }),
    ]),
  }),

  PLACEHOLDER_IMAGE: "images/placeholder.svg",
});

/**
 * NovaCart - Central API client
 * ------------------------------------------------------------
 * The ONLY place that talks to the Django REST Framework API.
 * Every module (catalogue, auth, cart, orders) goes through
 * NovaCartApi.request(), so URLs, headers, timeouts, error
 * parsing and 401 handling behave the same everywhere.
 *
 *   NovaCartApi.isEnabled()                      -> CONFIG.API.ENABLED
 *   NovaCartApi.request("PRODUCTS")              -> GET JSON
 *   NovaCartApi.request("ORDERS", { method: "POST", body, auth: true })
 *   NovaCartApi.getAll("PRODUCTS")               -> follows DRF pagination
 *   NovaCartApi.session                          -> token + public user info
 *
 * Errors are thrown as NovaCartApi.ApiError:
 *   status 0 = network/timeout, fieldErrors = DRF field messages.
 * A 401 on an authenticated request clears the stored session
 * and fires a window "auth:unauthorized" event.
 */
(function () {
  "use strict";

  const CONFIG = window.NovaCartConfig;
  const KEYS = CONFIG.STORAGE_KEYS;

  class ApiError extends Error {
    constructor(message, status = 0, fieldErrors = {}, serverMessage = "") {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.fieldErrors = fieldErrors;
      this.serverMessage = serverMessage;
    }
  }

  /* ---------- Session: token + public user details only ---------- */
  // "Remember me" uses localStorage; otherwise sessionStorage.
  // Passwords are never stored.
  const session = {
    stores() {
      const list = [];
      try { list.push(window.localStorage); } catch (e) { /* blocked */ }
      try { list.push(window.sessionStorage); } catch (e) { /* blocked */ }
      return list;
    },

    save(token, user, remember) {
      this.clear();
      try {
        const store = remember ? window.localStorage : window.sessionStorage;
        store.setItem(KEYS.AUTH_TOKEN, JSON.stringify(token));
        if (user) {
          // Whitelist safe fields so a password can never be persisted.
          const { id, email, full_name, first_name, last_name, phone, role } = user;
          store.setItem(KEYS.USER, JSON.stringify({ id, email, full_name, first_name, last_name, phone, role }));
        }
        return true;
      } catch (error) {
        return false;
      }
    },

    read(key) {
      for (const store of this.stores()) {
        try {
          const raw = store.getItem(key);
          if (raw) return JSON.parse(raw);
        } catch (e) { /* ignore corrupt values */ }
      }
      return null;
    },

    getToken() {
      return this.read(KEYS.AUTH_TOKEN);
    },

    getUser() {
      return this.read(KEYS.USER);
    },

    isAuthenticated() {
      return Boolean(this.getToken());
    },

    clear() {
      this.stores().forEach((store) => {
        try {
          store.removeItem(KEYS.AUTH_TOKEN);
          store.removeItem(KEYS.USER);
        } catch (e) { /* ignore */ }
      });
    },
  };

  /* ---------- URLs ---------- */
  function buildUrl(endpoint, pathParams = {}, query = null) {
    const path = CONFIG.API.ENDPOINTS[endpoint];
    if (!path) throw new Error(`Unknown API endpoint: ${endpoint}`);
    let url = CONFIG.API.BASE_URL.replace(/\/+$/, "") + path;
    Object.keys(pathParams).forEach((key) => {
      url = url.replace(`{${key}}`, encodeURIComponent(pathParams[key]));
    });
    if (query) {
      const qs = new URLSearchParams(query).toString();
      if (qs) url += (url.includes("?") ? "&" : "?") + qs;
    }
    return url;
  }

  /* ---------- DRF error payload -> ApiError ---------- */
  // Handles {detail}, {non_field_errors}, {field: [msg]} and nested
  // serializer errors such as {shipping_address: {city: [msg]}}.
  function toError(status, data) {
    const fieldErrors = {};
    let serverMessage = "";
    let message =
      status === 401 ? "Please log in to continue."
      : status === 403 ? "You don't have permission to do that."
      : status === 404 ? "We couldn't find what you were looking for."
      : status === 429 ? "Too many requests. Please wait a moment and try again."
      : status >= 500 ? "The server had a problem. Please try again shortly."
      : "Please check the details and try again.";

    if (data && typeof data === "object" && !Array.isArray(data)) {
      const flatten = (value) => (Array.isArray(value)
        ? value.filter((v) => typeof v !== "object").join(" ")
        : String(value));
      Object.entries(data).forEach(([key, value]) => {
        if (key === "detail" || key === "non_field_errors") {
          message = serverMessage = flatten(value);
        } else if (value && typeof value === "object" && !Array.isArray(value)) {
          Object.entries(value).forEach(([sub, subValue]) => {
            fieldErrors[`${key}.${sub}`] = flatten(subValue);
          });
        } else {
          fieldErrors[key] = flatten(value);
        }
      });
    }
    return new ApiError(message, status, fieldErrors, serverMessage);
  }

  /* ---------- Request ---------- */
  // auth: true sends the stored token. Public endpoints (catalogue,
  // login, register) do not, because DRF rejects a stale token with
  // 401 even on views that allow anonymous access.
  async function request(endpoint, { method = "GET", body, pathParams = {}, query = null, auth = false, url = null } = {}) {
    if (!CONFIG.API.ENABLED) {
      throw new ApiError("The NovaCart backend is not connected (demo mode).", 0);
    }

    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const token = auth ? session.getToken() : null;
    if (token) headers.Authorization = `${CONFIG.AUTH.TOKEN_SCHEME} ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.API.TIMEOUT_MS);
    let response;
    try {
      response = await fetch(url || buildUrl(endpoint, pathParams, query), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      throw new ApiError(
        error.name === "AbortError"
          ? "The server took too long to respond. Please try again."
          : "We couldn't reach the server. Check your connection and try again.",
        0
      );
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    if (response.status !== 204) {
      try { data = await response.json(); } catch (e) { /* empty or non-JSON body */ }
    }

    if (!response.ok) {
      if (response.status === 401 && token) {
        session.clear();
        window.dispatchEvent(new CustomEvent("auth:unauthorized"));
      }
      throw toError(response.status, data);
    }
    return data;
  }

  // GET a list endpoint and follow DRF pagination ({count, next, results}).
  // Plain arrays are returned as-is.
  async function getAll(endpoint, options = {}) {
    let data = await request(endpoint, options);
    if (Array.isArray(data)) return data;
    if (!data || !Array.isArray(data.results)) {
      throw new ApiError("Unexpected response from the server.", 200);
    }
    const items = [...data.results];
    let pages = 1;
    while (data.next && pages < CONFIG.API.MAX_PAGES) {
      data = await request(endpoint, { ...options, url: data.next });
      items.push(...(data.results || []));
      pages += 1;
    }
    return items;
  }

  window.NovaCartApi = Object.freeze({
    isEnabled: () => CONFIG.API.ENABLED,
    request,
    getAll,
    buildUrl,
    toError,
    ApiError,
    session,
  });
})();
