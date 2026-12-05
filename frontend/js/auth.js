/**
 * NovaCart - Authentication (login.html, register.html)
 * ------------------------------------------------------------
 * Validators  - pure field validation helpers
 * AuthSession - token / user storage (from js/config.js)
 * AuthService - login/register/logout via NovaCartApi
 * AuthForms   - form wiring: inline errors, show/hide password
 *
 * Real vs demo:
 *   API.ENABLED = true   -> requests go to the DRF backend.
 *   API.ENABLED = false  -> demo mode: forms are validated only.
 *                           No account is created, nobody is
 *                           signed in and nothing is stored.
 * Depends on js/config.js. Load after js/main.js.
 */
(function () {
  "use strict";

  const CONFIG = window.NovaCartConfig;
  const AUTH = CONFIG.AUTH;

  /* ======================================================
     Validators - return an error message or "" if valid
     ====================================================== */
  const Validators = {
    email(value) {
      if (!value) return "Email is required.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return "Enter a valid email address.";
      return "";
    },

    password(value) {
      if (!value) return "Password is required.";
      if (value.length < AUTH.PASSWORD_MIN_LENGTH) {
        return `Password must be at least ${AUTH.PASSWORD_MIN_LENGTH} characters.`;
      }
      if (value.length > AUTH.PASSWORD_MAX_LENGTH) {
        return `Password must be at most ${AUTH.PASSWORD_MAX_LENGTH} characters.`;
      }
      return "";
    },

    // Login only checks presence: the server decides if it is correct.
    loginPassword(value) {
      return value ? "" : "Password is required.";
    },

    fullName(value) {
      if (!value) return "Full name is required.";
      if (value.length < 2) return "Enter your full name.";
      if (value.length > 100) return "Name must be at most 100 characters.";
      return "";
    },

    phone(value) {
      if (!value) return ""; // optional
      const digits = value.replace(/\D/g, "");
      if (!/^\+?[\d\s()-]+$/.test(value) || digits.length < 10 || digits.length > 15) {
        return "Enter a valid phone number (10–15 digits).";
      }
      return "";
    },

    confirmPassword(value, form) {
      if (!value) return "Please confirm your password.";
      if (value !== form.elements.password.value) return "Passwords do not match.";
      return "";
    },

    terms(_value, form) {
      return form.elements.terms.checked ? "" : "You must accept the terms to continue.";
    },
  };

  /* ======================================================
     AuthSession / ApiError - shared from the central API
     client in js/config.js (token + public user info only)
     ====================================================== */
  const Api = window.NovaCartApi;
  const AuthSession = Api.session;
  const { ApiError } = Api;

  /* ======================================================
     AuthService - auth calls through NovaCartApi
     ====================================================== */
  const AuthService = {
    isDemo() {
      return !CONFIG.API.ENABLED && AUTH.DEMO_MODE;
    },

    // Kept for orders.js and future modules: thin wrappers over NovaCartApi
    request(method, endpoint, options = {}) {
      return Api.request(endpoint, { ...options, method });
    },

    post(endpoint, body, options = {}) {
      return Api.request(endpoint, { ...options, method: "POST", body });
    },

    // Supports DRF authtoken ({token}), dj-rest-auth ({key}) and SimpleJWT ({access}).
    extractToken(data) {
      return data ? data.token || data.key || data.access || null : null;
    },

    async login({ email, password, remember }) {
      if (!CONFIG.API.ENABLED) return { demo: true };
      const data = await this.post("LOGIN", { email, password });
      const token = this.extractToken(data);
      if (!token) throw new ApiError("Login response did not include a token.", 200);
      AuthSession.save(token, data.user || null, remember);
      if (window.NovaCartCart?.syncWithServer) {
        await window.NovaCartCart.syncWithServer();
      }
      return { demo: false, user: data.user || null };
    },

    async register({ fullName, email, phone, password, confirmPassword }) {
      if (!CONFIG.API.ENABLED) return { demo: true };
      const data = await this.post("REGISTER", {
        full_name: fullName,
        email,
        phone: phone || "",
        password,
        password_confirm: confirmPassword,
      });
      const token = this.extractToken(data);
      if (token) {
        AuthSession.save(token, data.user || null, false);
        if (window.NovaCartCart?.syncWithServer) {
          await window.NovaCartCart.syncWithServer();
        }
      }
      return { demo: false, signedIn: Boolean(token) };
    },

    async logout() {
      if (CONFIG.API.ENABLED && AuthSession.isAuthenticated()) {
        try { await this.post("LOGOUT", {}, { auth: true }); } catch (e) { /* still clear locally */ }
      }
      AuthSession.clear();
    },

    async requestPasswordReset(email) {
      if (!CONFIG.API.ENABLED) return { demo: true };
      await this.post("PASSWORD_RESET", { email });
      return { demo: false };
    },
  };

  /* ======================================================
     AuthForms - DOM wiring
     ====================================================== */
  const EYE = '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  const EYE_OFF = '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>';

  // Maps API field names to form field names
  const API_FIELD_MAP = { full_name: "fullName", password_confirm: "confirmPassword", password2: "confirmPassword" };

  const AuthForms = {
    fieldError(form, name, message) {
      const input = form.elements[name];
      const error = form.querySelector(`[data-error-for="${name}"]`);
      if (!input || !error) return;
      error.textContent = message;
      if (!input.setAttribute) return; // radio groups (RadioNodeList)
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
      input.closest(".form-field")?.classList.toggle("is-invalid", Boolean(message));
    },

    validateField(form, name, rules) {
      const input = form.elements[name];
      // Passwords are never trimmed (spaces may be intentional)
      const value = "password" in input.dataset ? input.value : input.value.trim();
      const message = rules[name] ? rules[name](value, form) : "";
      this.fieldError(form, name, message);
      return !message;
    },

    validateAll(form, rules) {
      let firstInvalid = null;
      Object.keys(rules).forEach((name) => {
        if (!this.validateField(form, name, rules) && !firstInvalid) firstInvalid = form.elements[name];
      });
      if (firstInvalid) firstInvalid.focus();
      return !firstInvalid;
    },

    // Validate on blur, re-check on input once a field has been flagged
    bindLiveValidation(form, rules, linked = {}) {
      Object.keys(rules).forEach((name) => {
        const input = form.elements[name];
        const event = input.type === "checkbox" ? "change" : "blur";
        input.addEventListener(event, () => this.validateField(form, name, rules));
        input.addEventListener("input", () => {
          if (input.getAttribute("aria-invalid") === "true") this.validateField(form, name, rules);
          const dependent = linked[name];
          if (dependent && form.elements[dependent].value) this.validateField(form, dependent, rules);
          this.alert(form, "");
        });
      });
    },

    alert(form, message, type = "error") {
      const box = form.querySelector("[data-form-alert]");
      if (!box) return;
      box.textContent = message;
      box.className = `form-alert form-alert--${type}`;
      box.hidden = !message;
    },

    setBusy(form, busy, label) {
      const button = form.querySelector("[type='submit']");
      if (!button.dataset.label) button.dataset.label = button.textContent.trim();
      button.disabled = busy;
      button.setAttribute("aria-busy", String(busy));
      button.textContent = busy ? label : button.dataset.label;
    },

    // Field errors go under their inputs; any the form can't show join the alert
    applyServerErrors(form, error, fieldMap = API_FIELD_MAP) {
      const unplaced = [];
      Object.entries(error.fieldErrors || {}).forEach(([key, message]) => {
        const name = fieldMap[key] || key;
        if (form.querySelector(`[data-error-for="${name}"]`)) this.fieldError(form, name, message);
        else unplaced.push(message);
      });
      const base = error.message || "Something went wrong. Please try again.";
      this.alert(form, [base, ...unplaced].join(" "));
    },

    initPasswordToggles(root) {
      root.querySelectorAll("[data-toggle-password]").forEach((button) => {
        const input = document.getElementById(button.dataset.togglePassword);
        const render = (visible) => {
          button.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${visible ? EYE_OFF : EYE}</svg>`;
          button.setAttribute("aria-label", visible ? "Hide password" : "Show password");
          button.setAttribute("aria-pressed", String(visible));
        };
        render(false);
        button.addEventListener("click", () => {
          const visible = input.type === "password";
          input.type = visible ? "text" : "password";
          render(visible);
          input.focus();
        });
      });
    },

    showModeNotice() {
      const notice = document.querySelector("[data-auth-mode]");
      if (notice) notice.hidden = CONFIG.API.ENABLED;
    },

    redirectTarget() {
      const next = new URLSearchParams(window.location.search).get("next") || "";
      // Only allow same-site relative pages (no protocol, no //host)
      return /^[\w-]+\.html([?#].*)?$/.test(next) ? next : AUTH.LOGIN_REDIRECT;
    },

    clearPasswords(form) {
      form.querySelectorAll("input[data-password]").forEach((input) => {
        input.value = "";
      });
    },

    login() {
      const form = document.getElementById("login-form");
      if (!form) return;
      const rules = { email: Validators.email, password: Validators.loginPassword };

      this.initPasswordToggles(form);
      this.bindLiveValidation(form, rules);

      const params = new URLSearchParams(window.location.search);
      if (CONFIG.API.ENABLED && AuthSession.isAuthenticated()) {
        const user = AuthSession.getUser();
        this.alert(form, `You're already logged in${user && user.email ? ` as ${user.email}` : ""}. Logging in again will switch accounts.`, "info");
      }
      if (params.get("registered") === "1") {
        this.alert(form, "Account created. Please log in.", "success");
      }

      form.querySelector("[data-forgot-password]").addEventListener("click", async (event) => {
        event.preventDefault();
        const email = form.elements.email.value.trim();
        if (Validators.email(email)) {
          this.fieldError(form, "email", "Enter your email above to reset your password.");
          form.elements.email.focus();
          return;
        }
        this.alert(
          form,
          CONFIG.API.ENABLED
            ? "Password reset isn't available yet. Please contact support."
            : "Password reset will be available once the NovaCart backend is connected.",
          "info"
        );
      });

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        this.alert(form, "");
        if (!this.validateAll(form, rules)) return;

        this.setBusy(form, true, "Logging in…");
        try {
          const result = await AuthService.login({
            email: form.elements.email.value.trim(),
            password: form.elements.password.value,
            remember: form.elements.remember.checked,
          });
          this.clearPasswords(form);
          if (result.demo) {
            this.alert(form, "Demo mode: your details are valid, but you have not been signed in. Login will work once the NovaCart backend is connected.", "info");
          } else {
            this.alert(form, "Logged in. Redirecting…", "success");
            window.location.assign(this.redirectTarget());
          }
        } catch (error) {
          form.elements.password.value = "";
          const generic = !Object.keys(error.fieldErrors || {}).length && !error.serverMessage;
          if ((error.status === 400 || error.status === 401) && generic) {
            error.message = "Incorrect email or password.";
          }
          this.applyServerErrors(form, error);
        } finally {
          this.setBusy(form, false);
        }
      });
    },

    register() {
      const form = document.getElementById("register-form");
      if (!form) return;
      const rules = {
        fullName: Validators.fullName,
        email: Validators.email,
        phone: Validators.phone,
        password: Validators.password,
        confirmPassword: Validators.confirmPassword,
        terms: Validators.terms,
      };

      this.initPasswordToggles(form);
      this.bindLiveValidation(form, rules, { password: "confirmPassword" });

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        this.alert(form, "");
        if (!this.validateAll(form, rules)) return;

        this.setBusy(form, true, "Creating account…");
        try {
          const result = await AuthService.register({
            fullName: form.elements.fullName.value.trim(),
            email: form.elements.email.value.trim(),
            phone: form.elements.phone.value.trim(),
            password: form.elements.password.value,
            confirmPassword: form.elements.confirmPassword.value,
          });
          this.clearPasswords(form);
          if (result.demo) {
            this.alert(form, "Demo mode: your details are valid, but no account was created. Registration will work once the NovaCart backend is connected.", "info");
          } else if (result.signedIn) {
            this.alert(form, "Account created. Redirecting…", "success");
            window.location.assign(this.redirectTarget());
          } else {
            window.location.assign("login.html?registered=1");
          }
        } catch (error) {
          this.clearPasswords(form);
          this.applyServerErrors(form, error);
        } finally {
          this.setBusy(form, false);
        }
      });
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const page = document.body.dataset.page;
    if (page !== "login" && page !== "register") return;
    AuthForms.showModeNotice();
    AuthForms[page]();
  });

  window.NovaCartAuth = { Validators, AuthSession, AuthService, ApiError, Forms: AuthForms };
})();
