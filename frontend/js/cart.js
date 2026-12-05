/**
 * NovaCart - Cart management module
 * ------------------------------------------------------------
 * Single source of truth for the shopping cart.
 *
 * Storage format (LocalStorage, key CONFIG.STORAGE_KEYS.CART):
 *   [{ productId: Number, quantity: Number }, ...]
 *
 * Only IDs and quantities are stored. Names, prices and stock
 * always come from the current product catalogue, so the cart
 * never shows stale prices. When the Django REST Framework
 * backend is connected, the same methods can be backed by the
 * /cart/ endpoint without changing the pages that use them.
 *
 * Every change fires a "cart:updated" event on document.
 * Depends on: js/config.js
 */
(function () {
  "use strict";

  const CONFIG = window.NovaCartConfig;
  const KEY = CONFIG.STORAGE_KEYS.CART;

  /* ---------- Low-level storage ---------- */
  function readRaw() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(KEY));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return []; // corrupted or unavailable storage
    }
  }

  function write(items) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(items));
    } catch (error) {
      /* storage full or blocked: cart lives for this page view only */
    }
  }

  function notify() {
    document.dispatchEvent(new CustomEvent("cart:updated"));
  }

  function isServerSynced() {
    const api = window.NovaCartApi;
    return Boolean(CONFIG.API.ENABLED && api && api.session && api.session.isAuthenticated());
  }

  function serverSync(fn) {
    if (!isServerSynced()) return;
    fn(window.NovaCartApi).catch(() => { /* keep localStorage state intact on transient network failure */ });
  }

  function isPositiveInteger(value) {
    return Number.isInteger(value) && value > 0;
  }

  /**
   * Returns a clean list: valid shapes only, positive integer
   * quantities, and one entry per product (duplicates merged).
   */
  function sanitize(rawItems) {
    const merged = new Map();
    rawItems.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const productId = Number(item.productId);
      const quantity = Number(item.quantity);
      if (!isPositiveInteger(productId) || !isPositiveInteger(quantity)) return;
      merged.set(productId, (merged.get(productId) || 0) + quantity);
    });
    return Array.from(merged, ([productId, quantity]) => ({ productId, quantity }));
  }

  /* ---------- Public API ---------- */
  const Cart = {
    /** Clean cart items; repairs storage silently if it was invalid. */
    getItems() {
      const raw = readRaw();
      const clean = sanitize(raw);
      if (JSON.stringify(raw) !== JSON.stringify(clean)) write(clean);
      return clean;
    },

    save(items) {
      write(sanitize(items));
      notify();
    },

    getCount() {
      return this.getItems().reduce((total, item) => total + item.quantity, 0);
    },

    getQuantity(productId) {
      const item = this.getItems().find((entry) => entry.productId === Number(productId));
      return item ? item.quantity : 0;
    },

    /**
     * Adds a product. If it is already in the cart, its quantity
     * is increased (no duplicate entries). Stock is enforced.
     */
    addItem(product, quantity = 1) {
      const qty = Number(quantity);
      if (!product || !isPositiveInteger(qty)) {
        return { added: false, reason: "invalid" };
      }

      const items = this.getItems();
      const existing = items.find((item) => item.productId === product.id);
      const currentQty = existing ? existing.quantity : 0;

      if (currentQty + qty > product.stock) {
        return {
          added: false,
          reason: "stock",
          inCart: currentQty,
          available: Math.max(product.stock - currentQty, 0),
        };
      }

      if (existing) {
        existing.quantity += qty;
      } else {
        items.push({ productId: product.id, quantity: qty });
      }
      this.save(items);
      serverSync((api) => api.request("CART", { method: "POST", auth: true, body: { product_id: product.id, quantity: qty } }));
      return { added: true };
    },

    /**
     * Sets an exact quantity, clamped between 1 and stock.
     * Returns the quantity actually stored.
     */
    setQuantity(product, quantity) {
      const items = this.getItems();
      const item = items.find((entry) => entry.productId === product.id);
      if (!item) return 0;

      const requested = parseInt(quantity, 10);
      const clamped = Math.min(Math.max(Number.isNaN(requested) ? 1 : requested, 1), product.stock);
      if (clamped !== item.quantity) {
        item.quantity = clamped;
        this.save(items);
        serverSync((api) => api.request("CART_ITEM", { method: "PATCH", auth: true, pathParams: { id: product.id }, body: { quantity: clamped } }));
      }
      return clamped;
    },

    removeItem(productId) {
      const id = Number(productId);
      const items = this.getItems();
      const next = items.filter((item) => item.productId !== id);
      if (next.length !== items.length) {
        this.save(next);
        serverSync((api) => api.request("CART_ITEM", { method: "DELETE", auth: true, pathParams: { id } }));
      }
    },

    clear() {
      this.save([]);
      serverSync((api) => api.request("CART", { method: "DELETE", auth: true }));
    },

    async syncWithServer() {
      if (!isServerSynced()) return;
      try {
        const localItems = this.getItems().map((item) => ({ product_id: item.productId, quantity: item.quantity }));
        const data = await window.NovaCartApi.request("CART_SYNC", {
          method: "PUT",
          auth: true,
          body: { items: localItems },
        });
        if (data && Array.isArray(data.items)) {
          const next = sanitize(data.items.map((item) => ({ productId: item.product_id, quantity: item.quantity })));
          if (JSON.stringify(this.getItems()) !== JSON.stringify(next)) {
            this.save(next);
          }
        }
      } catch (_) { /* keep localStorage state if server sync fails */ }
    },

    async loadFromServer() {
      if (!isServerSynced()) return;
      try {
        const data = await window.NovaCartApi.request("CART", { auth: true });
        if (data && Array.isArray(data.items)) {
          const next = sanitize(data.items.map((item) => ({ productId: item.product_id, quantity: item.quantity })));
          if (JSON.stringify(this.getItems()) !== JSON.stringify(next)) {
            this.save(next);
          }
        }
      } catch (_) { /* keep localStorage state if server fetch fails */ }
    },

    /**
     * Checks the cart against the product catalogue:
     *  - removes unknown IDs and out-of-stock products
     *  - lowers quantities above available stock
     * Returns cart lines with product data plus what changed.
     */
    reconcile(products) {
      const catalogue = new Map(products.map((product) => [product.id, product]));
      const removed = [];
      const adjusted = [];
      const lines = [];

      this.getItems().forEach((item) => {
        const product = catalogue.get(item.productId);
        if (!product || product.stock < 1) {
          removed.push(product ? product.name : `Product #${item.productId}`);
          return;
        }
        let quantity = item.quantity;
        if (quantity > product.stock) {
          quantity = product.stock;
          adjusted.push(product.name);
        }
        lines.push({ product, quantity, lineTotal: product.price * quantity });
      });

      if (removed.length || adjusted.length) {
        this.save(lines.map((line) => ({ productId: line.product.id, quantity: line.quantity })));
      }
      return { lines, removed, adjusted };
    },

    /** Subtotal, shipping and total for a list of reconciled lines. */
    calculateTotals(lines) {
      const { FREE_THRESHOLD, FEE } = CONFIG.SHIPPING;
      const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
      const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
      const shipping = subtotal === 0 || subtotal >= FREE_THRESHOLD ? 0 : FEE;
      return {
        itemCount,
        subtotal,
        shipping,
        total: subtotal + shipping,
        amountToFreeShipping: subtotal > 0 && shipping > 0 ? FREE_THRESHOLD - subtotal : 0,
      };
    },
  };

  // Keep other open tabs in sync with changes made here
  window.addEventListener("storage", (event) => {
    if (event.key === KEY) notify();
  });

  window.NovaCartCart = Cart;
})();
