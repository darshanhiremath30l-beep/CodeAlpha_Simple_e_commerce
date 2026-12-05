/**
 * NovaCart - Checkout, order confirmation and order history
 * ------------------------------------------------------------
 * OrderService - builds the order JSON and talks to the DRF API
 * OrderView    - shared HTML helpers (status badge, line items)
 * Pages        - checkout, orderConfirmation, orders
 *
 * Real vs demo:
 *   API.ENABLED = true  -> POST /orders/. An order is only shown
 *                          as placed after the backend confirms it.
 *   API.ENABLED = false -> if ORDERS.DEMO_MODE, a clearly labelled
 *                          simulated order is saved in this browser.
 *                          Nothing is sent, charged or shipped, and
 *                          the cart is left unchanged.
 * No payment is processed anywhere in the frontend.
 * Depends on config.js, cart.js, main.js and auth.js (in that order).
 */
(function () {
  "use strict";

  const CONFIG = window.NovaCartConfig;
  const KEYS = CONFIG.STORAGE_KEYS;
  const { Utils, ApiService, Cart, UI } = window.NovaCart;
  const { Validators, AuthSession, AuthService, ApiError, Forms } = window.NovaCartAuth;
  const esc = Utils.escapeHtml;

  /* ======================================================
     Storage helpers (demo orders + last confirmed order)
     ====================================================== */
  const store = {
    get(storage, key, fallback) {
      try {
        const raw = window[storage].getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    set(storage, key, value) {
      try {
        window[storage].setItem(key, JSON.stringify(value));
        return true;
      } catch (e) {
        return false;
      }
    },
    remove(storage, key) {
      try { window[storage].removeItem(key); } catch (e) { /* ignore */ }
    },
  };

  const newReference = () =>
    window.crypto && window.crypto.randomUUID
      ? window.crypto.randomUUID()
      : `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  /* ======================================================
     OrderService
     ====================================================== */
  const OrderService = {
    isApi() {
      return CONFIG.API.ENABLED;
    },

    isDemo() {
      return !CONFIG.API.ENABLED && CONFIG.ORDERS.DEMO_MODE;
    },

    /**
     * Structured payload for POST /api/orders/.
     * Prices are sent for reference only: the backend must
     * recalculate them from its own product data.
     */
    buildPayload(details, lines, totals, paymentMethod, clientReference) {
      return {
        client_reference: clientReference, // lets the backend ignore duplicate submits
        customer: {
          full_name: details.fullName,
          email: details.email,
          phone: details.phone,
        },
        shipping_address: {
          address_line1: details.address1,
          address_line2: details.address2 || "",
          city: details.city,
          state: details.state,
          postal_code: details.pincode,
          country: CONFIG.ORDERS.COUNTRY,
        },
        payment_method: paymentMethod,
        notes: details.notes || "",
        items: lines.map(({ product, quantity }) => ({
          product_id: product.id,
          quantity,
          unit_price: product.price,
        })),
        client_totals: {
          currency: CONFIG.CURRENCY.CODE,
          subtotal: totals.subtotal,
          shipping: totals.shipping,
          total: totals.total,
        },
      };
    },

    async placeOrder(payload, lines) {
      if (this.isApi()) {
        const data = await AuthService.post("ORDERS", payload, { auth: true });
        const order = this.normalize(data);
        if (!order.id) {
          // Without an order reference we cannot claim the order exists.
          throw new ApiError("We couldn't confirm your order. Please check My Orders before trying again.", 200);
        }
        return { demo: false, order };
      }
      if (this.isDemo()) {
        return { demo: true, order: this.saveDemoOrder(payload, lines) };
      }
      throw new ApiError("Ordering is unavailable until the NovaCart backend is connected.", 0);
    },

    async getOrders() {
      if (this.isApi()) {
        const list = await window.NovaCartApi.getAll("ORDERS", { auth: true });
        return list.map((order) => this.normalize(order));
      }
      return this.isDemo() ? this.getDemoOrders() : [];
    },

    async getOrder(id) {
      if (this.isApi()) {
        const data = await AuthService.request("GET", "ORDER_DETAIL", { auth: true, pathParams: { id } });
        return this.normalize(data);
      }
      return this.getDemoOrders().find((order) => order.id === id) || null;
    },

    /* ---------- Demo (simulated) orders ---------- */
    getDemoOrders() {
      const list = store.get("localStorage", KEYS.DEMO_ORDERS, []);
      return Array.isArray(list) ? list.filter((o) => o && o.demo === true) : [];
    },

    saveDemoOrder(payload, lines) {
      const now = new Date();
      const order = {
        id: `DEMO-${now.getTime().toString(36).toUpperCase()}`,
        number: null,
        demo: true,
        status: "simulated",
        createdAt: now.toISOString(),
        customer: { ...payload.customer },
        shippingAddress: { ...payload.shipping_address },
        paymentMethod: payload.payment_method,
        notes: payload.notes,
        items: lines.map(({ product, quantity, lineTotal }) => ({
          productId: product.id,
          name: product.name,
          image: product.image,
          quantity,
          unitPrice: product.price,
          lineTotal,
        })),
        subtotal: payload.client_totals.subtotal,
        shipping: payload.client_totals.shipping,
        total: payload.client_totals.total,
      };
      const list = [order, ...this.getDemoOrders()].slice(0, CONFIG.ORDERS.DEMO_HISTORY_LIMIT);
      store.set("localStorage", KEYS.DEMO_ORDERS, list);
      return order;
    },

    clearDemoOrders() {
      store.remove("localStorage", KEYS.DEMO_ORDERS);
    },

    /* ---------- Backend response -> view model ---------- */
    normalize(data) {
      if (!data || typeof data !== "object") return { id: null, items: [] };
      const num = (value) => (value === undefined || value === null || value === "" ? null : Number(value));
      const items = (data.items || data.order_items || []).map((item) => {
        const product = item.product && typeof item.product === "object" ? item.product : {};
        const quantity = Number(item.quantity) || 0;
        const unitPrice = num(item.unit_price ?? item.price ?? product.price) ?? 0;
        return {
          productId: item.product_id ?? product.id ?? item.product ?? null,
          name: item.product_name || item.name || product.name || "Product",
          image: item.image || product.image || CONFIG.PLACEHOLDER_IMAGE,
          quantity,
          unitPrice,
          lineTotal: num(item.line_total ?? item.total) ?? unitPrice * quantity,
        };
      });
      const address = data.shipping_address || {};
      return {
        id: data.id !== undefined && data.id !== null ? String(data.id) : null,
        number: data.order_number || data.number || null,
        demo: false,
        status: String(data.status || "pending").toLowerCase(),
        createdAt: data.created_at || data.created || data.date || null,
        customer: data.customer || {
          full_name: data.full_name, email: data.email, phone: data.phone,
        },
        shippingAddress: address,
        paymentMethod: data.payment_method || "",
        notes: data.notes || "",
        items,
        subtotal: num(data.subtotal),
        shipping: num(data.shipping ?? data.shipping_fee),
        total: num(data.total ?? data.total_amount ?? data.grand_total),
      };
    },
  };

  /* ======================================================
     OrderView - shared markup
     ====================================================== */
  const STATUS = {
    simulated: { label: "Demo · not placed", tone: "demo" },
    pending: { label: "Pending", tone: "pending" },
    confirmed: { label: "Confirmed", tone: "info" },
    processing: { label: "Processing", tone: "info" },
    shipped: { label: "Shipped", tone: "info" },
    delivered: { label: "Delivered", tone: "success" },
    cancelled: { label: "Cancelled", tone: "danger" },
    canceled: { label: "Cancelled", tone: "danger" },
  };

  const ICON_BOX = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>';
  const ICON_CHECK = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_INFO = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';

  const dateFormatter = new Intl.DateTimeFormat(CONFIG.CURRENCY.LOCALE, { dateStyle: "medium", timeStyle: "short" });

  const OrderView = {
    price(value) {
      return value === null || value === undefined || Number.isNaN(value) ? "—" : Utils.formatPrice(value);
    },

    date(value) {
      const d = value ? new Date(value) : null;
      return d && !Number.isNaN(d.getTime()) ? dateFormatter.format(d) : "—";
    },

    reference(order) {
      return esc(order.number || order.id || "—");
    },

    status(status) {
      const info = STATUS[status] || { label: status ? status[0].toUpperCase() + status.slice(1) : "Unknown", tone: "pending" };
      return `<span class="status status--${info.tone}">${esc(info.label)}</span>`;
    },

    payment(id) {
      const method = CONFIG.ORDERS.PAYMENT_METHODS.find((m) => m.id === id);
      return esc(method ? method.label : id || "—");
    },

    address(a = {}) {
      const parts = [
        a.address_line1,
        a.address_line2,
        [a.city, a.state].filter(Boolean).join(", "),
        a.postal_code,
      ].filter(Boolean);
      return parts.length ? parts.map(esc).join("<br>") : "—";
    },

    itemList(items) {
      return `
        <ul class="order-items">
          ${items.map((item) => `
            <li class="order-item">
              <img class="order-item__img" src="${esc(item.image)}" alt="" loading="lazy" width="56" height="56">
              <div class="order-item__info">
                <p class="order-item__name">${item.productId ? `<a href="product-details.html?id=${encodeURIComponent(item.productId)}">${esc(item.name)}</a>` : esc(item.name)}</p>
                <p class="order-item__meta">Qty ${item.quantity} × ${this.price(item.unitPrice)}</p>
              </div>
              <p class="order-item__total">${this.price(item.lineTotal)}</p>
            </li>`).join("")}
        </ul>`;
    },

    totals(order) {
      const shipping = order.shipping === 0 ? '<span class="is-free">Free</span>' : this.price(order.shipping);
      return `
        <dl class="summary-rows">
          <div class="summary-row"><dt>Subtotal</dt><dd>${this.price(order.subtotal)}</dd></div>
          <div class="summary-row"><dt>Shipping</dt><dd>${shipping}</dd></div>
          <div class="summary-row summary-row--total"><dt>Total</dt><dd>${this.price(order.total)}</dd></div>
        </dl>`;
    },

    demoNotice(text) {
      return `<p class="form-alert form-alert--info order-demo-note"><strong>Simulated demo order.</strong> ${text}</p>`;
    },
  };

  /* ======================================================
     Pages
     ====================================================== */
  const INDIAN_STATES = [
    "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar",
    "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa",
    "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka",
    "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
    "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu",
    "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal",
  ];

  const required = (label) => (value) => (value ? "" : `${label} is required.`);

  const CheckoutRules = {
    fullName: Validators.fullName,
    email: Validators.email,
    phone: (value) => (value ? Validators.phone(value) : "Phone number is required."),
    address1: (value) => {
      if (!value) return "Address is required.";
      return value.length < 5 ? "Enter your full street address." : "";
    },
    city: required("City"),
    state: required("State"),
    pincode: (value) => {
      if (!value) return "PIN code is required.";
      return /^[1-9]\d{5}$/.test(value) ? "" : "Enter a valid 6-digit PIN code.";
    },
  };

  // Radio group: validated separately from the per-input rules above
  const validatePayment = (form) => {
    const chosen = form.querySelector("input[name='payment']:checked");
    const method = chosen && CONFIG.ORDERS.PAYMENT_METHODS.find((m) => m.id === chosen.value);
    const message = !chosen
      ? "Choose a payment method."
      : method && method.available ? "" : "This payment method is not available yet.";
    form.querySelector("[data-error-for='payment']").textContent = message;
    form.querySelector(".pay-options").classList.toggle("is-invalid", Boolean(message));
    return !message;
  };

  // DRF field names (flattened) -> checkout form fields
  const CHECKOUT_FIELD_MAP = {
    "customer.full_name": "fullName",
    "customer.email": "email",
    "customer.phone": "phone",
    "shipping_address.address_line1": "address1",
    "shipping_address.address_line2": "address2",
    "shipping_address.city": "city",
    "shipping_address.state": "state",
    "shipping_address.postal_code": "pincode",
    payment_method: "payment",
    notes: "notes",
  };

  const emptyCartView = () =>
    UI.emptyState(
      "Your cart is empty",
      "Add some products to your cart before checking out.",
      `<div class="empty-state__actions">
         <a href="products.html" class="btn btn--primary">Start shopping</a>
         <a href="cart.html" class="btn btn--outline">View cart</a>
       </div>`,
      ICON_BOX
    );

  const Pages = {
    async checkout() {
      const layout = document.getElementById("checkout-layout");
      const empty = document.getElementById("checkout-empty");
      const form = document.getElementById("checkout-form");
      const summary = document.getElementById("checkout-summary");
      if (!layout || !form) return;

      const modeNote = document.querySelector("[data-checkout-mode]");
      if (modeNote) modeNote.hidden = !OrderService.isDemo();

      // Payment options and states come from config
      document.getElementById("payment-options").innerHTML = CONFIG.ORDERS.PAYMENT_METHODS.map((m, i) => `
        <label class="pay-option${m.available ? "" : " is-disabled"}">
          <input type="radio" name="payment" value="${esc(m.id)}"${m.available ? "" : " disabled"}${i === 0 && m.available ? " checked" : ""} aria-describedby="pay-${esc(m.id)}-desc">
          <span class="pay-option__body">
            <span class="pay-option__label">${esc(m.label)}${m.available ? "" : ' <span class="pay-option__tag">Unavailable</span>'}</span>
            <span class="pay-option__desc" id="pay-${esc(m.id)}-desc">${esc(m.description)}</span>
          </span>
        </label>`).join("");
      form.elements.state.insertAdjacentHTML(
        "beforeend",
        INDIAN_STATES.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("")
      );

      // Prefill from a signed-in user (public fields only)
      const user = AuthSession.getUser();
      if (user) {
        const name = user.full_name || [user.first_name, user.last_name].filter(Boolean).join(" ");
        if (name) form.elements.fullName.value = name;
        if (user.email) form.elements.email.value = user.email;
        if (user.phone) form.elements.phone.value = user.phone;
      }

      let products;
      try {
        products = await ApiService.getProducts();
      } catch (error) {
        // Never fall back to local data: prices must come from the backend.
        layout.hidden = true;
        empty.hidden = false;
        empty.innerHTML = UI.errorState(error, "Couldn't load checkout");
        empty.querySelector("[data-retry]").addEventListener("click", () => window.location.reload());
        return;
      }
      let current = { lines: [], totals: null };

      const render = () => {
        const { lines, removed, adjusted } = Cart.reconcile(products);
        current = { lines, totals: lines.length ? Cart.calculateTotals(lines) : null };

        if (!lines.length) {
          layout.hidden = true;
          empty.hidden = false;
          empty.innerHTML = emptyCartView();
          return false;
        }
        layout.hidden = false;
        empty.hidden = true;

        const changes = [];
        if (removed.length) changes.push(`Removed unavailable items: ${removed.join(", ")}.`);
        if (adjusted.length) changes.push(`Quantity lowered to available stock for: ${adjusted.join(", ")}.`);
        if (changes.length) Forms.alert(form, changes.join(" "), "info");

        const { totals } = current;
        const order = { subtotal: totals.subtotal, shipping: totals.shipping, total: totals.total };
        summary.innerHTML = `
          <h2 id="summary-title" class="cart-summary__title">Order summary <span class="checkout-count">(${totals.itemCount} ${totals.itemCount === 1 ? "item" : "items"})</span></h2>
          ${OrderView.itemList(lines.map(({ product, quantity, lineTotal }) => ({
            productId: product.id, name: product.name, image: product.image,
            quantity, unitPrice: product.price, lineTotal,
          })))}
          ${OrderView.totals(order)}
          ${totals.shipping ? `<p class="cart-summary__note">Add <strong>${Utils.formatPrice(totals.amountToFreeShipping)}</strong> more to get free delivery.</p>` : ""}
          <button type="submit" form="checkout-form" class="btn btn--primary btn--block" data-place-order>
            ${OrderService.isApi() ? "Place order" : "Place demo order"}
          </button>
          <a href="cart.html" class="btn btn--outline btn--block">Edit cart</a>
          <p class="cart-summary__meta">${OrderService.isApi()
            ? "Your order is confirmed only after our server accepts it."
            : "Demo mode: no order is sent and no payment is taken."}</p>`;
        return true;
      };

      if (!render()) return;
      document.addEventListener("cart:updated", render);

      Forms.bindLiveValidation(form, CheckoutRules);
      form.querySelector(".pay-options").addEventListener("change", () => validatePayment(form));
      let clientReference = newReference();

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        Forms.alert(form, "");

        // Re-check the cart right before submitting (another tab may have changed it)
        if (!render()) return;
        const fieldsOk = Forms.validateAll(form, CheckoutRules);
        const paymentOk = validatePayment(form);
        if (!fieldsOk || !paymentOk) {
          Forms.alert(form, "Please fix the highlighted fields.");
          return;
        }

        const v = (name) => form.elements[name].value.trim();
        const details = {
          fullName: v("fullName"), email: v("email"), phone: v("phone"),
          address1: v("address1"), address2: v("address2"),
          city: v("city"), state: v("state"), pincode: v("pincode"), notes: v("notes"),
        };
        const payment = form.querySelector("input[name='payment']:checked").value;
        const payload = OrderService.buildPayload(details, current.lines, current.totals, payment, clientReference);

        const button = summary.querySelector("[data-place-order]");
        const label = button.textContent.trim();
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        button.textContent = "Placing order…";

        try {
          const result = await OrderService.placeOrder(payload, current.lines);
          if (!result.demo) {
            // Backend confirmed: only now is the cart cleared.
            Cart.clear();
            store.set("sessionStorage", KEYS.LAST_ORDER, result.order);
          }
          clientReference = newReference();
          window.location.assign(`order-confirmation.html?id=${encodeURIComponent(result.order.id)}`);
        } catch (error) {
          const alertBox = form.querySelector("[data-form-alert]");
          if (error.status === 401 || error.status === 403) {
            Forms.alert(form, "Please log in to place your order. Your cart is saved.");
            alertBox.insertAdjacentHTML("beforeend", ' <a class="form-link" href="login.html?next=checkout.html">Log in</a>');
          } else {
            Forms.applyServerErrors(form, error, CHECKOUT_FIELD_MAP);
          }
          alertBox.scrollIntoView({ behavior: "smooth", block: "center" });
          button.disabled = false;
          button.removeAttribute("aria-busy");
          button.textContent = label;
        }
      });
    },

    async orderConfirmation() {
      const root = document.getElementById("confirmation-root");
      if (!root) return;
      const id = Utils.getQueryParam("id");

      let order = null;
      let error = null;
      if (id) {
        try {
          order = await OrderService.getOrder(id);
        } catch (e) {
          error = e;
          // The backend already confirmed this order at checkout; use that response.
          const last = store.get("sessionStorage", KEYS.LAST_ORDER, null);
          if (last && last.id === id) order = last;
        }
      }

      if (!order || !order.id) {
        root.innerHTML = UI.emptyState(
          "Order not found",
          error && error.status === 401
            ? "Please log in to view this order."
            : "We couldn't find this order. Check My Orders for your order history.",
          `<div class="empty-state__actions">
             <a href="orders.html" class="btn btn--primary">My orders</a>
             <a href="products.html" class="btn btn--outline">Continue shopping</a>
           </div>`,
          ICON_BOX
        );
        return;
      }

      const demo = order.demo === true;
      document.title = `${demo ? "Demo order" : "Order confirmed"} | NovaCart`;
      const heroTitle = document.getElementById("page-title");
      if (heroTitle) heroTitle.textContent = demo ? "Demo order simulated" : "Order confirmed";

      root.innerHTML = `
        <div class="confirm">
          <div class="confirm__head">
            <span class="confirm__icon${demo ? " confirm__icon--demo" : ""}">${demo ? ICON_INFO : ICON_CHECK}</span>
            <h2 class="confirm__title" tabindex="-1">${demo ? "This was a simulated order" : "Thank you, your order has been placed"}</h2>
            <p class="confirm__text">${demo
              ? "The NovaCart backend isn't connected, so this order was <strong>not placed</strong>. Nothing was sent, no payment was taken, nothing will ship, and your cart was not changed."
              : `We've received your order${order.customer && order.customer.email ? ` and will send updates to <strong>${esc(order.customer.email)}</strong>` : ""}.`}</p>
          </div>
          <dl class="confirm__meta">
            <div><dt>${demo ? "Demo reference" : "Order number"}</dt><dd>${OrderView.reference(order)}</dd></div>
            <div><dt>Date</dt><dd>${OrderView.date(order.createdAt)}</dd></div>
            <div><dt>Status</dt><dd>${OrderView.status(order.status)}</dd></div>
            <div><dt>Payment</dt><dd>${OrderView.payment(order.paymentMethod)}</dd></div>
          </dl>
          <div class="confirm__grid">
            <section aria-labelledby="confirm-items">
              <h3 id="confirm-items" class="confirm__subtitle">Items</h3>
              ${OrderView.itemList(order.items)}
              ${OrderView.totals(order)}
            </section>
            <section aria-labelledby="confirm-ship">
              <h3 id="confirm-ship" class="confirm__subtitle">Shipping to</h3>
              <p class="confirm__address">${order.customer && order.customer.full_name ? `<strong>${esc(order.customer.full_name)}</strong><br>` : ""}${OrderView.address(order.shippingAddress)}${order.customer && order.customer.phone ? `<br>${esc(order.customer.phone)}` : ""}</p>
            </section>
          </div>
          <div class="confirm__actions">
            <a href="products.html" class="btn btn--primary">Continue shopping</a>
            <a href="orders.html" class="btn btn--outline">View my orders</a>
          </div>
        </div>`;
      root.querySelector(".confirm__title").focus();
    },

    async orders() {
      const root = document.getElementById("orders-root");
      if (!root) return;

      if (OrderService.isApi() && !AuthSession.isAuthenticated()) {
        root.innerHTML = UI.emptyState(
          "Log in to see your orders",
          "Your order history is linked to your NovaCart account.",
          `<div class="empty-state__actions">
             <a href="login.html?next=orders.html" class="btn btn--primary">Log in</a>
             <a href="register.html" class="btn btn--outline">Create account</a>
           </div>`,
          ICON_BOX
        );
        return;
      }

      root.innerHTML = UI.loading("Loading your orders…");
      let orders;
      try {
        orders = await OrderService.getOrders();
      } catch (error) {
        if (error.status === 401) {
          root.innerHTML = UI.emptyState(
            "Your session has expired",
            "Please log in again to see your orders.",
            '<div class="empty-state__actions"><a href="login.html?next=orders.html" class="btn btn--primary">Log in</a></div>',
            ICON_BOX
          );
        } else {
          root.innerHTML = UI.errorState(error, "Couldn't load your orders");
          root.querySelector("[data-retry]").addEventListener("click", () => window.location.reload());
        }
        return;
      }

      const render = () => {
        const demoNote = OrderService.isDemo()
          ? OrderView.demoNotice("The backend isn't connected, so orders below were never placed. They exist only in this browser.")
          : "";

        if (!orders.length) {
          root.innerHTML = demoNote + UI.emptyState(
            "No orders yet",
            "When you place an order, it will appear here.",
            `<div class="empty-state__actions"><a href="products.html" class="btn btn--primary">Start shopping</a></div>`,
            ICON_BOX
          );
          return;
        }

        root.innerHTML = `
          ${demoNote}
          <div class="orders-head">
            <p class="orders-head__count">${orders.length} ${orders.length === 1 ? "order" : "orders"}</p>
            ${OrderService.isDemo() ? '<button type="button" class="btn btn--outline btn--sm" data-clear-demo>Clear demo orders</button>' : ""}
          </div>
          <ol class="order-list">
            ${orders.map((order) => {
              const count = order.items.reduce((sum, item) => sum + item.quantity, 0);
              const preview = order.items.slice(0, 3).map((i) => esc(i.name)).join(", ")
                + (order.items.length > 3 ? ` +${order.items.length - 3} more` : "");
              return `
              <li class="order-card${order.demo ? " order-card--demo" : ""}">
                <div class="order-card__head">
                  <div>
                    <p class="order-card__label">${order.demo ? "Demo reference" : "Order"}</p>
                    <p class="order-card__id">${OrderView.reference(order)}</p>
                  </div>
                  <div>
                    <p class="order-card__label">Placed</p>
                    <p>${OrderView.date(order.createdAt)}</p>
                  </div>
                  <div>
                    <p class="order-card__label">Total</p>
                    <p class="order-card__total">${OrderView.price(order.total)}</p>
                  </div>
                  <div class="order-card__status">${OrderView.status(order.status)}</div>
                </div>
                <p class="order-card__preview">${count} ${count === 1 ? "item" : "items"}: ${preview}</p>
                <details class="order-card__details">
                  <summary>Order details</summary>
                  <div class="order-card__body">
                    <div>
                      ${OrderView.itemList(order.items)}
                      ${OrderView.totals(order)}
                    </div>
                    <dl class="order-card__info">
                      <div><dt>Shipping to</dt><dd>${order.customer && order.customer.full_name ? `${esc(order.customer.full_name)}<br>` : ""}${OrderView.address(order.shippingAddress)}</dd></div>
                      <div><dt>Contact</dt><dd>${esc((order.customer && [order.customer.email, order.customer.phone].filter(Boolean).join(" · ")) || "—")}</dd></div>
                      <div><dt>Payment</dt><dd>${OrderView.payment(order.paymentMethod)}</dd></div>
                      ${order.notes ? `<div><dt>Notes</dt><dd>${esc(order.notes)}</dd></div>` : ""}
                    </dl>
                  </div>
                </details>
              </li>`;
            }).join("")}
          </ol>`;
      };

      render();
      root.addEventListener("click", (event) => {
        if (!event.target.closest("[data-clear-demo]")) return;
        OrderService.clearDemoOrders();
        orders = [];
        render();
        UI.toast("Demo orders cleared.");
      });
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const map = { checkout: "checkout", "order-confirmation": "orderConfirmation", orders: "orders" };
    const key = map[document.body.dataset.page];
    if (key) Pages[key]();
  });

  window.NovaCartOrders = { OrderService };
})();
