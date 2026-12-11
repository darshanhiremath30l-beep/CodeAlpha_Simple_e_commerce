/**
 * NovaCart - Main application script
 * ------------------------------------------------------------
 * Modules (in order):
 *   Utils       - formatting and DOM helpers
 *   Storage     - safe LocalStorage wrapper
 *   ApiService  - data access layer (local data now, DRF later)
 *   Cart        - LocalStorage-backed cart
 *   UI          - reusable HTML components & toasts
 *   Layout      - shared header / footer
 *   Pages       - page-specific initialisers
 *
 * Each HTML page sets <body data-page="..."> so the right
 * initialiser runs. Depends on js/config.js and js/data.js.
 */
(function () {
  "use strict";

  const CONFIG = window.NovaCartConfig;
  const DATA = window.NovaCartData;

  /* ======================================================
     Utils
     ====================================================== */
  const Utils = {
    priceFormatter: new Intl.NumberFormat(CONFIG.CURRENCY.LOCALE, {
      style: "currency",
      currency: CONFIG.CURRENCY.CODE,
      maximumFractionDigits: 0,
    }),

    formatPrice(amount) {
      return this.priceFormatter.format(amount);
    },

    discountPercent(price, originalPrice) {
      if (!originalPrice || originalPrice <= price) return 0;
      return Math.round(((originalPrice - price) / originalPrice) * 100);
    },

    escapeHtml(value) {
      return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    },

    getQueryParam(name) {
      return new URLSearchParams(window.location.search).get(name);
    },

    isValidEmail(email) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    },
  };

  /* ======================================================
     Storage - LocalStorage wrapper (fails gracefully)
     ====================================================== */
  const Storage = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (error) {
        return fallback;
      }
    },

    set(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (error) {
        return false;
      }
    },
  };

  /* ======================================================
     ApiService - single entry point for catalogue data.
     API.ENABLED = false -> local sample data from js/data.js
     API.ENABLED = true  -> Django REST Framework via the
                            central client (NovaCartApi in
                            config.js). Local data is never
                            used as a fallback in API mode.
     Both sources are normalised to the same shape, so pages
     never need to know where data came from.
     ====================================================== */
  const Api = window.NovaCartApi;

  const ApiService = {
    cache: {},

    isApi() {
      return Api.isEnabled();
    },

    // One request per page load for shared lists
    once(key, loader) {
      if (!this.cache[key]) {
        this.cache[key] = loader().catch((error) => {
          delete this.cache[key]; // allow a retry after a failure
          throw error;
        });
      }
      return this.cache[key];
    },

    /* API (snake_case) or local (camelCase) -> frontend shape */
    normalizeProduct(raw) {
      const num = (value, fallback = 0) => {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
      };
      const category = raw.category && typeof raw.category === "object"
        ? raw.category.slug
        : raw.category_slug || raw.category;
      const original = raw.originalPrice ?? raw.original_price ?? raw.compare_at_price;
      const rawImages = Array.isArray(raw.images) ? raw.images.filter(Boolean) : [];
      const primaryImage = raw.image || raw.image_url || rawImages[0] || CONFIG.PLACEHOLDER_IMAGE;
      return {
        id: Number(raw.id),
        name: String(raw.name || "Untitled product"),
        slug: raw.slug || "",
        category: String(category || ""),
        price: num(raw.price),
        originalPrice: original === null || original === undefined || original === "" ? null : num(original),
        rating: num(raw.rating ?? raw.average_rating),
        reviewCount: num(raw.reviewCount ?? raw.review_count),
        stock: Math.max(0, Math.floor(num(raw.stock ?? raw.stock_quantity))),
        featured: Boolean(raw.featured ?? raw.is_featured),
        badge: raw.badge || "",
        image: primaryImage,
        images: rawImages.length ? rawImages : [primaryImage],
        description: String(raw.description || ""),
      };
    },

    normalizeCategory(raw) {
      return {
        id: Number(raw.id),
        slug: String(raw.slug || ""),
        name: String(raw.name || raw.slug || ""),
        description: String(raw.description || ""),
        image: raw.image || raw.image_url || CONFIG.PLACEHOLDER_IMAGE,
        productCount: raw.product_count !== undefined ? Number(raw.product_count) : null,
      };
    },

    async getCategories() {
      return this.once("categories", async () => {
        const list = this.isApi() ? await Api.getAll("CATEGORIES") : DATA.categories;
        const categories = list.map((c) => this.normalizeCategory(c));
        UI.setCategories(categories);
        return categories;
      });
    },

    async getProducts() {
      return this.once("products", async () => {
        const list = this.isApi() ? await Api.getAll("PRODUCTS") : DATA.products;
        return list.map((p) => this.normalizeProduct(p));
      });
    },

    async searchProducts(queryParams = {}) {
      if (!this.isApi()) return this.getProducts();
      const query = {};
      if (queryParams.query) query.q = queryParams.query;
      if (queryParams.category && queryParams.category !== "all") query.category = queryParams.category;
      if (queryParams.sort) query.sort = queryParams.sort;
      if (queryParams.limit) {
        query.page = 1;
        query.limit = queryParams.limit;
      }
      const list = await Api.getAll("PRODUCTS", { query });
      return list.map((p) => this.normalizeProduct(p));
    },

    async getFeaturedProducts(limit = 8) {
      if (this.isApi()) {
        const list = await Api.getAll("PRODUCTS", {
          query: { featured: "true", page: 1, limit },
        });
        return list.map((p) => this.normalizeProduct(p)).slice(0, limit);
      }
      const products = await this.getProducts();
      return products.filter((product) => product.featured).slice(0, limit);
    },

    // Returns null when the product doesn't exist
    async getProductById(id) {
      const numericId = Number(id);
      if (!id || !Number.isInteger(numericId) || numericId < 1) return null;
      if (this.cache.products) {
        const products = await this.getProducts();
        return products.find((product) => product.id === numericId) || null;
      }
      if (this.isApi()) {
        try {
          return this.normalizeProduct(await Api.request("PRODUCT_DETAIL", { pathParams: { id: numericId } }));
        } catch (error) {
          if (error.status === 404) return null;
          throw error;
        }
      }
      const product = DATA.products.find((item) => item.id === numericId);
      return product ? this.normalizeProduct(product) : null;
    },

    async subscribeNewsletter(email) {
      if (this.isApi()) {
        return Api.request("NEWSLETTER", { method: "POST", body: { email } });
      }
      // Demo mode: nothing is sent anywhere.
      return { email, demo: true };
    },
  };

  /* ======================================================
     Cart - centralized module from js/cart.js
     ====================================================== */
  const Cart = window.NovaCartCart;

  /* ======================================================
     Icons - inline SVG strings used by components
     ====================================================== */
  const svg = (paths, cls = "icon") =>
    `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

  const Icons = {
    bag: svg('<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>'),
    cart: svg('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.6L21 7H6"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', "search__icon"),
    menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    arrow: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
    emptySearch: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
    alert: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>'),
  };

  /* ======================================================
     UI - reusable components
     ====================================================== */
  const UI = {
    stars(rating) {
      const full = Math.round(rating);
      return "★".repeat(full) + "☆".repeat(5 - full);
    },

    // Filled by ApiService.getCategories(); demo data only in demo mode
    categoryMap: new Map(
      CONFIG.API.ENABLED ? [] : DATA.categories.map((item) => [item.slug, item.name])
    ),

    setCategories(categories) {
      this.categoryMap = new Map(categories.map((item) => [item.slug, item.name]));
    },

    categoryName(slug) {
      return this.categoryMap.get(slug) || slug;
    },

    loading(text = "Loading…") {
      return `<p class="loading-state" role="status">${Utils.escapeHtml(text)}</p>`;
    },

    // Error state with a retry button (data-retry is handled by the caller)
    errorState(error, title = "Something went wrong") {
      const message = error && error.message ? error.message : "Please try again.";
      return this.emptyState(
        Utils.escapeHtml(title),
        Utils.escapeHtml(message),
        '<div class="empty-state__actions"><button type="button" class="btn btn--primary" data-retry>Try again</button></div>',
        Icons.alert
      );
    },

    productCard(product) {
      const name = Utils.escapeHtml(product.name);
      const detailUrl = `product-details.html?id=${product.id}`;
      const discount = Utils.discountPercent(product.price, product.originalPrice);
      const badgeClass = product.badge === "Sale" ? "badge badge--sale" : "badge";

      return `
        <article class="product-card">
          <a href="${detailUrl}" class="product-card__media" tabindex="-1" aria-hidden="true">
            <img class="product-card__img" src="${Utils.escapeHtml(product.image)}" alt="" loading="lazy" width="600" height="600">
            ${product.badge ? `<span class="${badgeClass}">${Utils.escapeHtml(product.badge)}</span>` : ""}
          </a>
          <div class="product-card__body">
            <p class="product-card__category">${Utils.escapeHtml(this.categoryName(product.category))}</p>
            <h3 class="product-card__title"><a href="${detailUrl}">${name}</a></h3>
            <div class="rating" aria-label="Rated ${product.rating} out of 5 from ${product.reviewCount} reviews">
              <span class="rating__stars" aria-hidden="true">${this.stars(product.rating)}</span>
              <span aria-hidden="true">${product.rating} (${product.reviewCount})</span>
            </div>
            <div class="price">
              <span class="price__current">${Utils.formatPrice(product.price)}</span>
              ${discount ? `
                <span class="price__original"><span class="visually-hidden">Original price </span>${Utils.formatPrice(product.originalPrice)}</span>
                <span class="price__discount">${discount}% off</span>` : ""}
            </div>
          </div>
          <div class="product-card__actions">
            <a href="${detailUrl}" class="btn btn--outline btn--sm" aria-label="View details for ${name}">View details</a>
            <button type="button" class="btn btn--primary btn--sm" data-add-to-cart="${product.id}" aria-label="Add ${name} to cart"${product.stock > 0 ? "" : " disabled"}>
              ${product.stock > 0 ? "Add to cart" : "Out of stock"}
            </button>
          </div>
        </article>`;
    },

    emptyState(title, text, actionHtml = "", icon = Icons.emptySearch, level = "h2") {
      return `
        <div class="empty-state">
          <span class="empty-state__icon" aria-hidden="true">${icon}</span>
          <${level} class="empty-state__title">${title}</${level}>
          <p class="empty-state__text">${text}</p>
          ${actionHtml}
        </div>`;
    },

    productDetail(product) {
      const name = Utils.escapeHtml(product.name);
      const discount = Utils.discountPercent(product.price, product.originalPrice);
      const badgeClass = product.badge === "Sale" ? "badge badge--sale" : "badge";
      const inStock = product.stock > 0;
      const stockText = !inStock
        ? "Out of stock"
        : product.stock <= 5
          ? `Only ${product.stock} left in stock`
          : "In stock";
      const stockClass = !inStock ? "is-out" : product.stock <= 5 ? "is-low" : "is-in";

      const gallery = (product.images && product.images.length > 1 ? product.images : []).slice(0, 6);
      const thumbsHtml = gallery.length
        ? `<div class="detail__thumbs" role="group" aria-label="Product images">
             ${gallery.map((src, idx) => `
               <button type="button" class="detail__thumb${idx === 0 ? " is-active" : ""}" data-detail-thumb="${Utils.escapeHtml(src)}" aria-label="View image ${idx + 1}" aria-pressed="${idx === 0}">
                 <img src="${Utils.escapeHtml(src)}" alt="" loading="lazy" width="80" height="80">
               </button>`).join("")}
           </div>`
        : "";

      return `
        <div class="detail">
          <div class="detail__media">
            <img class="detail__img" src="${Utils.escapeHtml(product.image.replace("w=600", "w=1000"))}" alt="${name}" width="1000" height="1000">
            ${product.badge ? `<span class="${badgeClass}">${Utils.escapeHtml(product.badge)}</span>` : ""}
            ${thumbsHtml}
          </div>

          <div class="detail__info">
            <a class="detail__category" href="products.html?category=${encodeURIComponent(product.category)}">
              ${Utils.escapeHtml(this.categoryName(product.category))}
            </a>
            <h1 class="detail__title">${name}</h1>
            <div class="rating rating--lg" aria-label="Rated ${product.rating} out of 5 from ${product.reviewCount} reviews">
              <span class="rating__stars" aria-hidden="true">${this.stars(product.rating)}</span>
              <span aria-hidden="true">${product.rating} · ${product.reviewCount} reviews</span>
            </div>

            <div class="price price--lg">
              <span class="price__current">${Utils.formatPrice(product.price)}</span>
              ${discount ? `
                <span class="price__original"><span class="visually-hidden">Original price </span>${Utils.formatPrice(product.originalPrice)}</span>
                <span class="price__discount">Save ${discount}%</span>` : ""}
            </div>

            <p class="detail__desc">${Utils.escapeHtml(product.description)}</p>
            <p class="detail__stock ${stockClass}">${stockText}</p>

            <div class="detail__purchase">
              <div class="qty" role="group" aria-label="Quantity">
                <button type="button" class="qty__btn" data-qty-step="-1" aria-label="Decrease quantity">&minus;</button>
                <input id="detail-qty" class="qty__input" type="number" inputmode="numeric"
                       min="1" max="${Math.max(product.stock, 1)}" value="1" aria-label="Quantity"${inStock ? "" : " disabled"}>
                <button type="button" class="qty__btn" data-qty-step="1" aria-label="Increase quantity">+</button>
              </div>
              <button type="button" class="btn btn--primary detail__add" data-add-to-cart="${product.id}"
                      data-qty-input="detail-qty"${inStock ? "" : " disabled"}>
                ${Icons.bag} ${inStock ? "Add to cart" : "Out of stock"}
              </button>
            </div>

            <ul class="detail__perks">
              <li>Free delivery on orders of ${Utils.formatPrice(CONFIG.SHIPPING.FREE_THRESHOLD)} or more</li>
              <li>7-day easy returns</li>
              <li>Secure checkout</li>
            </ul>
          </div>
        </div>`;
    },

    categoryCard(category, productCount) {
      const name = Utils.escapeHtml(category.name);
      return `
        <li>
          <a class="category-card" href="products.html?category=${encodeURIComponent(category.slug)}">
            <img class="category-card__img" src="${Utils.escapeHtml(category.image)}" alt="" loading="lazy" width="300" height="300">
            <h3 class="category-card__name">${name}</h3>
            <p class="category-card__count">${productCount} ${productCount === 1 ? "product" : "products"}</p>
          </a>
        </li>`;
    },

    cartLine({ product, quantity, lineTotal }) {
      const name = Utils.escapeHtml(product.name);
      const detailUrl = `product-details.html?id=${product.id}`;
      const atMax = quantity >= product.stock;

      return `
        <li class="cart-item" data-id="${product.id}">
          <a href="${detailUrl}" class="cart-item__media" tabindex="-1" aria-hidden="true">
            <img src="${Utils.escapeHtml(product.image)}" alt="" loading="lazy" width="120" height="120">
          </a>
          <div class="cart-item__info">
            <p class="product-card__category">${Utils.escapeHtml(this.categoryName(product.category))}</p>
            <h3 class="cart-item__name"><a href="${detailUrl}">${name}</a></h3>
            <p class="cart-item__price">${Utils.formatPrice(product.price)} <span>each</span></p>
            ${atMax ? `<p class="cart-item__note">Max available: ${product.stock}</p>` : ""}
          </div>
          <div class="qty qty--sm" role="group" aria-label="Quantity for ${name}">
            <button type="button" class="qty__btn" data-cart-action="decrease"
                    aria-label="Decrease quantity of ${name}"${quantity <= 1 ? " disabled" : ""}>&minus;</button>
            <input class="qty__input" type="number" inputmode="numeric" min="1" max="${product.stock}"
                   value="${quantity}" data-cart-qty aria-label="Quantity of ${name}">
            <button type="button" class="qty__btn" data-cart-action="increase"
                    aria-label="Increase quantity of ${name}"${atMax ? " disabled" : ""}>+</button>
          </div>
          <p class="cart-item__total"><span class="visually-hidden">Item total: </span>${Utils.formatPrice(lineTotal)}</p>
          <button type="button" class="icon-btn cart-item__remove" data-cart-action="remove"
                  aria-label="Remove ${name} from cart">${Icons.trash}</button>
        </li>`;
    },

    cartView(lines, totals) {
      const itemLabel = `${totals.itemCount} ${totals.itemCount === 1 ? "item" : "items"}`;
      const shippingNote = totals.shipping
        ? `Add <strong>${Utils.formatPrice(totals.amountToFreeShipping)}</strong> more to get free delivery.`
        : "You've unlocked <strong>free delivery</strong>.";

      return `
        <div class="cart-layout">
          <div class="cart-panel">
            <div class="cart-panel__head">
              <h2 id="cart-items-title" class="cart-panel__title" tabindex="-1">Cart items <span>(${itemLabel})</span></h2>
              <button type="button" class="btn btn--outline btn--sm" data-cart-action="clear">
                ${Icons.trash} Clear cart
              </button>
            </div>
            <ul class="cart-list" aria-labelledby="cart-items-title">
              ${lines.map((line) => this.cartLine(line)).join("")}
            </ul>
          </div>

          <aside class="cart-summary" aria-labelledby="summary-title">
            <h2 id="summary-title" class="cart-summary__title">Order summary</h2>
            <dl class="summary-rows">
              <div class="summary-row">
                <dt>Subtotal (${itemLabel})</dt>
                <dd data-summary="subtotal">${Utils.formatPrice(totals.subtotal)}</dd>
              </div>
              <div class="summary-row">
                <dt>Shipping</dt>
                <dd data-summary="shipping">${totals.shipping ? Utils.formatPrice(totals.shipping) : '<span class="is-free">Free</span>'}</dd>
              </div>
              <div class="summary-row summary-row--total">
                <dt>Total</dt>
                <dd data-summary="total">${Utils.formatPrice(totals.total)}</dd>
              </div>
            </dl>
            <p class="cart-summary__note">${shippingNote}</p>
            <a href="checkout.html" class="btn btn--primary btn--block">Proceed to checkout</a>
            <a href="products.html" class="btn btn--outline btn--block">Continue shopping</a>
            <p class="cart-summary__meta">Your cart is saved in this browser.</p>
          </aside>
        </div>`;
    },

    toast(message) {
      let region = document.querySelector(".toast-region");
      if (!region) {
        region = document.createElement("div");
        region.className = "toast-region";
        region.setAttribute("role", "status");
        region.setAttribute("aria-live", "polite");
        document.body.appendChild(region);
      }
      const toast = document.createElement("div");
      toast.className = "toast";
      toast.innerHTML = message;
      region.appendChild(toast);
      window.setTimeout(() => toast.remove(), 3200);
    },
  };

  /* ======================================================
     Layout - shared header & footer (single source of truth)
     ====================================================== */
  const NAV_LINKS = [
    { label: "Home", href: "index.html", page: "home" },
    { label: "Products", href: "products.html", page: "products" },
    { label: "Categories", href: "index.html#categories", page: "categories" },
    { label: "My Orders", href: "orders.html", page: "orders" },
  ];

  const Layout = {
    logo() {
      return `
        <a href="index.html" class="logo" aria-label="${CONFIG.APP_NAME} home">
          <span class="logo__mark">
            <img class="logo__img" src="images/logo.png" alt="" width="40" height="40">
          </span>
          <span>Nova<span class="logo__accent">Cart</span></span>
        </a>`;
    },

    navList(activePage) {
      const items = NAV_LINKS.map((link) => {
        const isActive = link.page === activePage;
        return `<li><a class="nav__link${isActive ? " is-active" : ""}" href="${link.href}"${isActive ? ' aria-current="page"' : ""}>${link.label}</a></li>`;
      }).join("");
      return `<ul class="nav__list">${items}</ul>`;
    },

    // Signed-in state only exists in API mode (demo mode never signs in)
    authLinks() {
      const session = Api.session;
      if (Api.isEnabled() && session.isAuthenticated()) {
        const user = session.getUser() || {};
        const name = (user.first_name || user.full_name || user.email || "Account").split(" ")[0];
        return `
          <div class="auth-links">
            <a href="orders.html" class="auth-links__login" title="My orders">Hi, ${Utils.escapeHtml(name)}</a>
            <button type="button" class="btn btn--outline btn--sm" data-logout>Log out</button>
          </div>`;
      }
      return `
        <div class="auth-links">
          <a href="login.html" class="auth-links__login">Login</a>
          <a href="register.html" class="btn btn--primary btn--sm">Register</a>
        </div>`;
    },

    refreshAuthLinks() {
      document.querySelectorAll("#site-header .auth-links").forEach((el) => {
        el.outerHTML = this.authLinks();
      });
    },

    bindLogout() {
      document.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-logout]");
        if (!button) return;
        button.disabled = true;
        const auth = window.NovaCartAuth;
        if (auth) await auth.AuthService.logout();
        else Api.session.clear();
        this.refreshAuthLinks();
        UI.toast("You have been logged out.");
        if (["orders", "order-confirmation"].includes(document.body.dataset.page)) {
          window.location.assign("index.html");
        }
      });

      // Central client fires this when the server rejects the stored token
      window.addEventListener("auth:unauthorized", () => {
        this.refreshAuthLinks();
        UI.toast('Your session has expired. Please <a href="login.html">log in</a> again.');
      });
    },

    renderHeader(activePage) {
      const header = document.getElementById("site-header");
      if (!header) return;

      const query = Utils.escapeHtml(Utils.getQueryParam("q") || "");

      header.innerHTML = `
        <div class="container header__inner">
          ${this.logo()}
          <nav class="nav" aria-label="Main navigation">${this.navList(activePage)}</nav>

          <form class="search" role="search" action="products.html" method="get">
            <label for="site-search" class="visually-hidden">Search products</label>
            ${Icons.search}
            <input id="site-search" class="input" type="search" name="q" value="${query}" placeholder="Search products..." autocomplete="off">
          </form>

          <div class="header__actions">
            <a href="cart.html" class="icon-btn" data-cart-link aria-label="Cart">
              ${Icons.cart}
              <span class="cart-count" data-cart-count aria-hidden="true">0</span>
            </a>
            ${this.authLinks()}
            <button type="button" class="icon-btn menu-toggle" aria-expanded="false" aria-controls="mobile-panel" aria-label="Open menu">
              ${Icons.menu}
            </button>
          </div>
        </div>

        <div class="mobile-panel" id="mobile-panel">
          <nav aria-label="Mobile navigation">${this.navList(activePage)}</nav>
          ${this.authLinks()}
        </div>`;

      this.bindMenuToggle(header);
      this.updateCartCount();
    },

    bindMenuToggle(header) {
      const toggle = header.querySelector(".menu-toggle");
      const panel = header.querySelector(".mobile-panel");

      const setOpen = (open) => {
        panel.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
        toggle.innerHTML = open ? Icons.close : Icons.menu;
      };

      toggle.addEventListener("click", () => {
        setOpen(!panel.classList.contains("is-open"));
      });

      // Close after choosing a link (e.g. same-page #categories)
      panel.addEventListener("click", (event) => {
        if (event.target.closest("a")) setOpen(false);
      });

      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && panel.classList.contains("is-open")) {
          setOpen(false);
          toggle.focus();
        }
      });
    },

    updateCartCount() {
      const count = Cart.getCount();
      document.querySelectorAll("[data-cart-count]").forEach((badge) => {
        badge.textContent = count > 99 ? "99+" : String(count);
      });
      document.querySelectorAll("[data-cart-link]").forEach((link) => {
        link.setAttribute("aria-label", `Cart, ${count} ${count === 1 ? "item" : "items"}`);
      });
    },

    renderFooter() {
      const footer = document.getElementById("site-footer");
      if (!footer) return;

      const categoryLinks = (categories) => categories
        .slice(0, 4)
        .map((cat) => `<li><a href="products.html?category=${encodeURIComponent(cat.slug)}">${Utils.escapeHtml(cat.name)}</a></li>`)
        .join("");

      footer.innerHTML = `
        <div class="container">
          <div class="footer__grid">
            <div class="footer__brand">
              ${this.logo()}
              <p class="footer__about">
                Quality products across electronics, fashion, home and more,
                delivered with a simple and secure shopping experience.
              </p>
            </div>
            <nav aria-label="Shop">
              <h2 class="footer__heading">Shop</h2>
              <ul class="footer__links">
                <li><a href="products.html">All Products</a></li>
                <li hidden data-footer-categories></li>
              </ul>
            </nav>
            <nav aria-label="Account">
              <h2 class="footer__heading">Account</h2>
              <ul class="footer__links">
                <li><a href="login.html">Login</a></li>
                <li><a href="register.html">Create Account</a></li>
                <li><a href="orders.html">My Orders</a></li>
                <li><a href="cart.html">Shopping Cart</a></li>
              </ul>
            </nav>
            <div>
              <h2 class="footer__heading">Customer Care</h2>
              <ul class="footer__links">
                <li><a href="mailto:support@novacart.example">support@novacart.example</a></li>
                <li><a href="checkout.html">Checkout</a></li>
                <li><a href="index.html#newsletter">Newsletter</a></li>
              </ul>
            </div>
          </div>
          <div class="footer__bottom">
            <p>&copy; ${new Date().getFullYear()} ${CONFIG.APP_NAME}. All rights reserved.</p>
            ${Api.isEnabled() ? "" : '<p class="footer__demo">Demo mode: sample catalogue. No real accounts, orders or payments.</p>'}
            <p>Built for the CodeAlpha internship.</p>
          </div>
        </div>`;

      const slot = footer.querySelector("[data-footer-categories]");
      ApiService.getCategories()
        .then((categories) => { slot.outerHTML = categoryLinks(categories); })
        .catch(() => slot.remove());
    },
  };

  /* ======================================================
     Global behaviours
     ====================================================== */

  // Fallback for any image that fails to load (header, cards, hero...)
  function useFallbackImage(img) {
    if (img.dataset.fallback) return;
    img.dataset.fallback = "true";
    img.src = CONFIG.PLACEHOLDER_IMAGE;
  }

  function handleImageErrors() {
    // Images that already failed before this script ran
    document.querySelectorAll("img").forEach((img) => {
      if (img.complete && img.naturalWidth === 0) useFallbackImage(img);
    });
    // Images that fail later (including dynamically rendered ones)
    document.addEventListener(
      "error",
      (event) => {
        if (event.target.tagName === "IMG") useFallbackImage(event.target);
      },
      true
    );
  }

  // Delegated "Add to cart" handler for every product card
  function handleAddToCart() {
    document.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-add-to-cart]");
      if (!button) return;

      let product;
      try {
        product = await ApiService.getProductById(button.dataset.addToCart);
      } catch (error) {
        UI.toast(Utils.escapeHtml(error.message || "Couldn't add this item. Please try again."));
        return;
      }
      if (!product) {
        UI.toast("This product is no longer available.");
        return;
      }

      // Optional quantity source (used by the product details page)
      const qtyInput = button.dataset.qtyInput
        ? document.getElementById(button.dataset.qtyInput)
        : null;
      const quantity = qtyInput ? Math.max(parseInt(qtyInput.value, 10) || 1, 1) : 1;

      const name = Utils.escapeHtml(product.name);
      const result = Cart.addItem(product, quantity);
      if (result.added) {
        const label = quantity > 1 ? `${quantity} × ${name}` : name;
        UI.toast(`${label} added to cart. <a href="cart.html">View cart</a>`);
      } else if (result.available > 0) {
        UI.toast(`You already have ${result.inCart} in your cart. Only ${result.available} more can be added.`);
      } else {
        UI.toast(`You already have all ${product.stock} available units of ${name} in your cart.`);
      }
    });
  }

  function handleNewsletter() {
    const form = document.getElementById("newsletter-form");
    if (!form) return;

    const input = form.querySelector("input[type='email']");
    const note = document.getElementById("newsletter-note");

    const showNote = (message, state) => {
      note.textContent = message;
      note.classList.toggle("is-success", state === "success");
      note.classList.toggle("is-error", state === "error");
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = input.value.trim();

      if (!Utils.isValidEmail(email)) {
        input.setAttribute("aria-invalid", "true");
        showNote("Please enter a valid email address.", "error");
        input.focus();
        return;
      }

      input.removeAttribute("aria-invalid");
      try {
        const result = await ApiService.subscribeNewsletter(email);
        showNote(
          result && result.demo
            ? "Thanks! Subscriptions will be saved once the NovaCart backend is connected."
            : "Thanks for subscribing! Watch your inbox for our latest offers.",
          "success"
        );
        form.reset();
      } catch (error) {
        showNote("Something went wrong. Please try again later.", "error");
      }
    });
  }

  /* ======================================================
     Pages
     ====================================================== */
  /**
   * Shows a loading state in `container`, runs `load`, and on failure
   * shows an error state whose "Try again" button re-runs it.
   * Returns the loaded value, or null if loading failed.
   */
  async function withLoading(container, load, { text, errorTitle } = {}) {
    container.innerHTML = UI.loading(text);
    container.setAttribute("aria-busy", "true");
    try {
      return await load();
    } catch (error) {
      container.innerHTML = UI.errorState(error, errorTitle || "Couldn't load this page");
      container.querySelector("[data-retry]").addEventListener("click", () => window.location.reload());
      return null;
    } finally {
      container.removeAttribute("aria-busy");
    }
  }

  const Pages = {
    async home() {
      const categoryGrid = document.getElementById("category-grid");
      const productGrid = document.getElementById("featured-products");
      if (!categoryGrid && !productGrid) return;

      const target = productGrid || categoryGrid;
      if (categoryGrid && productGrid) categoryGrid.innerHTML = "";
      const data = await withLoading(target, () => Promise.all([
        ApiService.getCategories(),
        ApiService.getFeaturedProducts(8),
      ]), { text: "Loading products…", errorTitle: "Couldn't load products" });
      if (!data) {
        if (categoryGrid && productGrid) categoryGrid.closest("section")?.setAttribute("hidden", "");
        return;
      }
      const [categories, featured] = data;

      if (categoryGrid) {
        let demoProducts = [];
        if (!ApiService.isApi()) demoProducts = await ApiService.getProducts();
        categoryGrid.innerHTML = categories
          .map((category) => {
            const count =
              category.productCount !== null
                ? category.productCount
                : demoProducts.filter((p) => p.category === category.slug).length;
            return UI.categoryCard(category, count);
          })
          .join("");
      }

      if (productGrid) {
        productGrid.innerHTML = featured.length
          ? featured.map((product) => UI.productCard(product)).join("")
          : '<p class="empty-state">No featured products right now.</p>';
      }
    },

    /* ---------- Product listing (products.html) ---------- */
    async products() {
      const el = {
        grid: document.getElementById("product-list"),
        search: document.getElementById("product-search"),
        sort: document.getElementById("sort-select"),
        chips: document.getElementById("category-filters"),
        count: document.getElementById("results-count"),
        clear: document.getElementById("clear-filters"),
        title: document.getElementById("page-title"),
        crumb: document.getElementById("breadcrumb-current"),
        headerSearch: document.getElementById("site-search"),
      };
      if (!el.grid) return;

      const data = await withLoading(el.grid, () => Promise.all([
        ApiService.isApi() ? Promise.resolve([]) : ApiService.getProducts(),
        ApiService.getCategories(),
      ]), { text: "Loading products…", errorTitle: "Couldn't load products" });
      if (!data) {
        el.count.textContent = "";
        return;
      }
      const [products, categories] = data;
      const totalProductCount = ApiService.isApi()
        ? categories.reduce((sum, c) => sum + (c.productCount || 0), 0)
        : products.length;

      const SORTERS = {
        featured: (a, b) => Number(b.featured) - Number(a.featured),
        "price-asc": (a, b) => a.price - b.price,
        "price-desc": (a, b) => b.price - a.price,
        "name-asc": (a, b) => a.name.localeCompare(b.name),
        "name-desc": (a, b) => b.name.localeCompare(a.name),
      };
      const DEFAULTS = { query: "", category: "all", sort: "featured" };

      // Initial state comes from the URL (?q=&category=&sort=)
      const params = new URLSearchParams(window.location.search);
      const urlCategory = params.get("category");
      const urlSort = params.get("sort");
      const state = {
        query: (params.get("q") || "").trim(),
        category: categories.some((c) => c.slug === urlCategory) ? urlCategory : "all",
        sort: Object.prototype.hasOwnProperty.call(SORTERS, urlSort) ? urlSort : "featured",
      };

      // Pre-computed lowercase search text per product
      const searchIndex = new Map(
        products.map((p) => [
          p.id,
          `${p.name} ${p.description} ${UI.categoryName(p.category)}`.toLowerCase(),
        ])
      );

      const renderChips = () => {
        const chip = (slug, label, count) => `
          <button type="button" class="chip${state.category === slug ? " is-active" : ""}"
                  data-category="${slug}" aria-pressed="${state.category === slug}">
            ${Utils.escapeHtml(label)} <span class="chip__count">${count}</span>
          </button>`;
        el.chips.innerHTML =
          chip("all", "All", totalProductCount) +
          categories
            .map((c) => chip(c.slug, c.name, ApiService.isApi() ? (c.productCount || 0) : products.filter((p) => p.category === c.slug).length))
            .join("");
      };

      const getResults = () => {
        const terms = state.query.toLowerCase().split(/\s+/).filter(Boolean);
        return products
          .filter((p) => state.category === "all" || p.category === state.category)
          .filter((p) => terms.every((term) => searchIndex.get(p.id).includes(term)))
          .sort(SORTERS[state.sort]);
      };

      const syncUrl = () => {
        const next = new URLSearchParams();
        if (state.query) next.set("q", state.query);
        if (state.category !== DEFAULTS.category) next.set("category", state.category);
        if (state.sort !== DEFAULTS.sort) next.set("sort", state.sort);
        const qs = next.toString();
        window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
      };

      const render = (results) => {
        const heading = state.category === "all" ? "All Products" : UI.categoryName(state.category);
        el.title.textContent = heading;
        el.crumb.textContent = heading;
        document.title = `${heading} | ${CONFIG.APP_NAME}`;

        el.grid.innerHTML = results.length
          ? results.map((p) => UI.productCard(p)).join("")
          : UI.emptyState(
              "No products found",
              state.query
                ? `We couldn't find anything matching "${Utils.escapeHtml(state.query)}". Try a different search term or category.`
                : "There are no products in this category yet.",
              '<button type="button" class="btn btn--primary" data-clear-filters>Clear filters</button>'
            );

        const noun = results.length === 1 ? "product" : "products";
        el.count.textContent = state.query
          ? `${results.length} ${noun} found for "${state.query}"`
          : `Showing ${results.length} of ${totalProductCount} products`;

        const isFiltered =
          state.query !== DEFAULTS.query ||
          state.category !== DEFAULTS.category ||
          state.sort !== DEFAULTS.sort;
        el.clear.hidden = !isFiltered;

        syncUrl();
      };

      let requestSeq = 0;
      const refreshResults = async () => {
        if (!ApiService.isApi()) {
          render(getResults());
          return;
        }
        const seq = ++requestSeq;
        el.grid.setAttribute("aria-busy", "true");
        try {
          const results = await ApiService.searchProducts(state);
          if (seq === requestSeq) render(results);
        } catch (error) {
          if (seq === requestSeq) {
            el.grid.innerHTML = UI.errorState(error, "Couldn't load products");
            el.grid.querySelector("[data-retry]")?.addEventListener("click", () => refreshResults());
          }
        } finally {
          if (seq === requestSeq) el.grid.removeAttribute("aria-busy");
        }
      };

      const update = (changes) => {
        Object.assign(state, changes);
        renderChips();
        refreshResults();
      };

      const clearFilters = () => {
        el.search.value = "";
        el.sort.value = DEFAULTS.sort;
        if (el.headerSearch) el.headerSearch.value = "";
        update({ ...DEFAULTS });
        el.search.focus();
      };

      // Initial UI values
      el.search.value = state.query;
      el.sort.value = state.sort;

      // Listing search (live, debounced) - mirrors the header search box
      let debounceId;
      el.search.addEventListener("input", () => {
        window.clearTimeout(debounceId);
        debounceId = window.setTimeout(() => {
          if (el.headerSearch) el.headerSearch.value = el.search.value;
          update({ query: el.search.value.trim() });
        }, 200);
      });
      el.search.closest("form").addEventListener("submit", (event) => {
        event.preventDefault();
        window.clearTimeout(debounceId);
        update({ query: el.search.value.trim() });
      });

      // Header search on this page filters in place instead of reloading
      const headerForm = el.headerSearch && el.headerSearch.closest("form");
      if (headerForm) {
        headerForm.addEventListener("submit", (event) => {
          event.preventDefault();
          el.search.value = el.headerSearch.value;
          update({ query: el.headerSearch.value.trim() });
          el.grid.scrollIntoView({ block: "start" });
        });
      }

      el.sort.addEventListener("change", () => update({ sort: el.sort.value }));

      el.chips.addEventListener("click", (event) => {
        const chip = event.target.closest("[data-category]");
        if (chip) update({ category: chip.dataset.category });
      });

      el.clear.addEventListener("click", clearFilters);
      el.grid.addEventListener("click", (event) => {
        if (event.target.closest("[data-clear-filters]")) clearFilters();
      });

      renderChips();
      refreshResults();
    },

    /* ---------- Product details (product-details.html) ---------- */
    async productDetails() {
      const container = document.getElementById("product-detail");
      const relatedSection = document.getElementById("related-section");
      const relatedGrid = document.getElementById("related-products");
      const crumbCategory = document.getElementById("breadcrumb-category");
      const crumbCurrent = document.getElementById("breadcrumb-current");
      if (!container) return;

      relatedSection.hidden = true;
      let loaded = false;
      const product = await withLoading(container, async () => {
        const [item] = await Promise.all([
          ApiService.getProductById(Utils.getQueryParam("id")),
          ApiService.getCategories(),
        ]);
        loaded = true;
        return item;
      }, { text: "Loading product…", errorTitle: "Couldn't load this product" });
      if (!loaded) {
        crumbCurrent.textContent = "Error";
        crumbCategory.hidden = true;
        crumbCategory.nextElementSibling.hidden = true; // its "/" separator
        return;
      }

      if (!product) {
        document.title = `Product not found | ${CONFIG.APP_NAME}`;
        crumbCurrent.textContent = "Not found";
        crumbCategory.hidden = true;
        crumbCategory.nextElementSibling.hidden = true; // its "/" separator
        relatedSection.hidden = true;
        container.innerHTML = UI.emptyState(
          "Product not found",
          "The product you're looking for doesn't exist or is no longer available.",
          '<a href="products.html" class="btn btn--primary">Browse all products</a>',
          undefined,
          "h1"
        );
        return;
      }

      document.title = `${product.name} | ${CONFIG.APP_NAME}`;
      crumbCategory.href = `products.html?category=${encodeURIComponent(product.category)}`;
      crumbCategory.textContent = UI.categoryName(product.category);
      crumbCurrent.textContent = product.name;
      container.innerHTML = UI.productDetail(product);
      this.bindQuantitySelector(container, product.stock);
      this.bindGalleryThumbs(container);

      // Related: same category first, then other products, max 4
      let all;
      try {
        all = ApiService.isApi()
          ? await ApiService.searchProducts({ category: product.category, limit: 8 })
          : await ApiService.getProducts();
      } catch (error) {
        return; // related products are optional
      }
      const others = all.filter((p) => p.id !== product.id);
      const related = [
        ...others.filter((p) => p.category === product.category),
        ...others.filter((p) => p.category !== product.category && p.featured),
      ].slice(0, 4);

      relatedGrid.innerHTML = related.map((p) => UI.productCard(p)).join("");
      relatedSection.hidden = related.length === 0;
    },

    bindGalleryThumbs(scope) {
      const mainImg = scope.querySelector(".detail__img");
      const thumbs = scope.querySelectorAll("[data-detail-thumb]");
      if (!mainImg || !thumbs.length) return;
      scope.addEventListener("click", (event) => {
        const btn = event.target.closest("[data-detail-thumb]");
        if (!btn) return;
        mainImg.src = btn.dataset.detailThumb;
        delete mainImg.dataset.fallback;
        thumbs.forEach((t) => {
          const active = t === btn;
          t.classList.toggle("is-active", active);
          t.setAttribute("aria-pressed", String(active));
        });
      });
    },

    bindQuantitySelector(scope, max) {
      const input = scope.querySelector(".qty__input");
      const [minus, plus] = scope.querySelectorAll("[data-qty-step]");
      if (!input) return;

      const set = (value) => {
        const clean = Math.min(Math.max(parseInt(value, 10) || 1, 1), Math.max(max, 1));
        input.value = clean;
        minus.disabled = clean <= 1 || max < 1;
        plus.disabled = clean >= max || max < 1;
      };

      scope.addEventListener("click", (event) => {
        const step = event.target.closest("[data-qty-step]");
        if (step) set(Number(input.value) + Number(step.dataset.qtyStep));
      });
      input.addEventListener("change", () => set(input.value));
      set(1);
    },

    /* ---------- Shopping cart (cart.html) ---------- */
    async cart() {
      const root = document.getElementById("cart-root");
      if (!root) return;
      const notice = document.getElementById("cart-notice");
      const live = document.getElementById("cart-live");

      const products = await withLoading(root, () => ApiService.getProducts(), {
        text: "Loading your cart…",
        errorTitle: "Couldn't load your cart",
      });
      if (!products) return; // cart in storage is left untouched
      const productsById = new Map(products.map((product) => [product.id, product]));
      let rendering = false;

      // Remember which control had focus so re-rendering keeps keyboard position
      const focusKey = () => {
        const el = document.activeElement;
        const item = el && el.closest && el.closest(".cart-item");
        if (!item || !root.contains(el)) return null;
        return { id: item.dataset.id, action: el.dataset.cartAction || "qty" };
      };

      const restoreFocus = (key) => {
        if (!key) return;
        const item = root.querySelector(`.cart-item[data-id="${key.id}"]`);
        const target = item
          ? item.querySelector(key.action === "qty" ? "[data-cart-qty]" : `[data-cart-action="${key.action}"]`)
          : null;
        // Fall back to a sensible control if that one is gone or disabled
        const fallback = item
          ? item.querySelector("[data-cart-qty]")
          : root.querySelector("#cart-items-title") || root.querySelector(".empty-state a");
        (target && !target.disabled ? target : fallback)?.focus();
      };

      const render = (announce = false) => {
        rendering = true;
        const key = focusKey();
        const { lines, removed, adjusted } = Cart.reconcile(products);

        const messages = [];
        if (removed.length) {
          messages.push(`Removed ${removed.length === 1 ? "an item that is" : "items that are"} no longer available: ${removed.join(", ")}.`);
        }
        if (adjusted.length) {
          messages.push(`Quantity lowered to available stock for: ${adjusted.join(", ")}.`);
        }
        if (messages.length) {
          notice.textContent = messages.join(" ");
          notice.hidden = false;
        }

        if (!lines.length) {
          root.innerHTML = UI.emptyState(
            "Your cart is empty",
            "Looks like you haven't added anything yet. Explore our products and find something you'll love.",
            `<div class="empty-state__actions">
               <a href="products.html" class="btn btn--primary">Start shopping</a>
               <a href="index.html#categories" class="btn btn--outline">Browse categories</a>
             </div>`,
            Icons.bag
          );
          if (announce) live.textContent = "Your cart is now empty.";
        } else {
          const totals = Cart.calculateTotals(lines);
          root.innerHTML = UI.cartView(lines, totals);
          if (announce) live.textContent = `Cart updated. Total ${Utils.formatPrice(totals.total)}.`;
        }

        restoreFocus(key);
        rendering = false;
      };

      root.addEventListener("click", (event) => {
        const button = event.target.closest("[data-cart-action]");
        if (!button) return;
        const action = button.dataset.cartAction;

        if (action === "clear") {
          if (window.confirm("Remove all items from your cart?")) {
            Cart.clear();
            UI.toast("Your cart has been cleared.");
          }
          return;
        }

        const id = Number(button.closest(".cart-item").dataset.id);
        const product = productsById.get(id);
        if (!product) {
          Cart.removeItem(id);
          return;
        }

        const current = Cart.getQuantity(id);
        if (action === "increase") Cart.setQuantity(product, current + 1);
        if (action === "decrease") Cart.setQuantity(product, current - 1);
        if (action === "remove") {
          Cart.removeItem(id);
          UI.toast(`${Utils.escapeHtml(product.name)} removed from cart.`);
        }
      });

      // Typed quantities: invalid values are corrected to 1..stock
      root.addEventListener("change", (event) => {
        const input = event.target.closest("[data-cart-qty]");
        if (!input) return;
        const product = productsById.get(Number(input.closest(".cart-item").dataset.id));
        if (product) input.value = Cart.setQuantity(product, input.value);
      });

      // Any cart change (this page, other pages' buttons, other tabs) re-renders
      document.addEventListener("cart:updated", () => {
        if (!rendering) render(true);
      });

      render();
    },
  };

  /* ======================================================
     Bootstrap
     ====================================================== */
  document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;

    handleImageErrors();
    Layout.renderHeader(page);
    Layout.renderFooter();
    handleAddToCart();
    handleNewsletter();
    Layout.bindLogout();

    // Header count follows every cart change (including other tabs, via cart.js)
    document.addEventListener("cart:updated", () => Layout.updateCartCount());

    // Sync server cart when authenticated, then drop unknown / unavailable products.
    // The cart page does this itself so it can tell the shopper what changed.
    // Pages that load products themselves (cart, checkout) reconcile there.
    // If loading fails the stored cart is left untouched.
    const initCart = async () => {
      if (Api.isEnabled() && Api.session.isAuthenticated() && Cart.loadFromServer) {
        await Cart.loadFromServer();
      }
      if (page !== "cart" && page !== "checkout" && Cart.getItems().length > 0) {
        ApiService.getProducts()
          .then((products) => {
            Cart.reconcile(products);
            Layout.updateCartCount();
          })
          .catch(() => { /* keep the stored cart as-is */ });
      }
    };
    initCart();

    const pageKey = page === "product-details" ? "productDetails" : page;
    if (typeof Pages[pageKey] === "function") Pages[pageKey]();
  });

  // Expose modules for later stages and debugging.
  window.NovaCart = { Utils, Storage, ApiService, Cart, UI, Layout };
})();
