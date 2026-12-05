# NovaCart – Multi-Category E-Commerce Frontend

HTML, CSS and vanilla JavaScript. No frameworks, no build step.
Designed to connect to a **Django + Django REST Framework + SQLite** backend.

## Folder structure

```
novacart/
├── index.html                 Home: hero, categories, featured products, newsletter
├── products.html              Listing: search, category filters, sorting (URL-synced)
├── product-details.html       Product page: quantity selector, related products
├── cart.html                  Cart: quantities, remove/clear, totals, shipping rule
├── checkout.html              Contact + shipping form, payment method, order summary
├── order-confirmation.html    Confirmed (backend) or simulated (demo) order summary
├── orders.html                Order history with expandable details
├── login.html                 Login form
├── register.html              Registration form
├── README.md
├── css/
│   ├── style.css              Design tokens + all components (sections 1–19)
│   └── responsive.css         Breakpoints: 1100 / 1024 / 900 / 768 / 560 px
├── images/
│   └── placeholder.svg        Fallback for any image that fails to load
└── js/
    ├── config.js              Settings, endpoints AND the central API client (NovaCartApi)
    ├── data.js                Sample catalogue (demo mode only)
    ├── cart.js                LocalStorage cart (sanitised, cross-tab sync)
    ├── main.js                Utils, catalogue service, UI, header/footer, catalogue pages
    ├── auth.js                Login/register validation and auth calls
    └── orders.js              Checkout, confirmation, order history
```

Script order on every page: `config.js → data.js → cart.js → main.js → (auth.js) → (orders.js)`.

## Run locally

Serve the `novacart/` folder over HTTP (recommended; API mode requires it):

```bash
cd novacart
python -m http.server 5500
# open http://127.0.0.1:5500/index.html
```

Opening `index.html` directly (file://) also works in demo mode.

### Demo mode vs API mode

| Setting (`js/config.js`) | Default | Effect |
|---|---|---|
| `API.ENABLED` | `false` | `false` = sample catalogue from `data.js`; `true` = all data from Django |
| `API.BASE_URL` | `http://127.0.0.1:8000/api` | Django API root |
| `AUTH.DEMO_MODE` | `true` | Login/register only validate; nobody is signed in, nothing is stored |
| `ORDERS.DEMO_MODE` | `true` | "Place demo order" saves a clearly labelled *simulated* order in this browser |
| `AUTH.TOKEN_SCHEME` | `Token` | `Authorization` header scheme (`Bearer` for SimpleJWT) |

In API mode the sample data is **never** used as a fallback. If the server fails,
pages show an error with a "Try again" button, and the stored cart is left untouched.
Demo mode is labelled in the footer, on the auth forms, on checkout and on every simulated order.

## Django REST Framework API contract

All requests and responses are JSON. Authenticated endpoints expect
`Authorization: Token <key>`. Prices may be numbers or decimal strings (`"7999.00"`).
Any list endpoint may return a plain array or DRF pagination
(`{"count", "next", "previous", "results"}`). The frontend follows `next` automatically.

Errors follow DRF defaults and are shown to the user:
`{"detail": "..."}`, `{"non_field_errors": ["..."]}`, `{"field": ["..."]}`,
nested: `{"shipping_address": {"postal_code": ["..."]}}`.
A `401` on an authenticated request logs the user out locally and asks them to log in again.

**CORS:** install `django-cors-headers` and allow the frontend origin
(for example `http://127.0.0.1:5500`).

### Catalogue (public, no token)

`GET /api/categories/`
```json
[{ "id": 1, "slug": "electronics", "name": "Electronics",
   "description": "Audio, wearables and smart gadgets", "image": "https://…/electronics.jpg" }]
```

`GET /api/products/` (list) and `GET /api/products/{id}/` (single, `404 {"detail": "Not found."}` if missing)
```json
{ "id": 101, "name": "Wireless Noise-Cancelling Headphones", "slug": "wireless-headphones",
  "category": "electronics",
  "price": "7999.00", "original_price": "11999.00",
  "rating": 4.6, "review_count": 312, "stock": 24,
  "is_featured": true, "badge": "Bestseller",
  "image": "https://…/headphones.jpg",
  "description": "Over-ear headphones with active noise cancellation…" }
```
`category` may also be a nested object `{ "id": 1, "slug": "electronics", "name": "Electronics" }`.
`original_price`, `badge` and `image` may be `null`.

`POST /api/newsletter/` → body `{ "email": "a@b.com" }` → `201`

### Authentication

`POST /api/auth/register/`
```json
{ "full_name": "Asha Rao", "email": "asha@example.com", "phone": "+91 98765 43210",
  "password": "********", "password_confirm": "********" }
```
→ `201` with `{ "token": "…", "user": {…} }` (user is signed in), or a `201` without a token
(user is sent to the login page). → `400 {"email": ["A user with this email already exists."]}`

`POST /api/auth/login/` → body `{ "email": "…", "password": "…" }`
```json
{ "token": "9944b09199c62bcf9418ad846dd0e4bbdfc6ee4b",
  "user": { "id": 7, "email": "asha@example.com", "full_name": "Asha Rao",
            "first_name": "Asha", "last_name": "Rao", "phone": "+91 98765 43210" } }
```
`{ "key": … }` (dj-rest-auth) and `{ "access": … }` (SimpleJWT) are also accepted.
Wrong credentials → `400 {"non_field_errors": ["Unable to log in with provided credentials."]}`.
Only `id, email, full_name, first_name, last_name, phone` are stored. Passwords never are.

`POST /api/auth/logout/` (token) → `204`
`GET /api/auth/user/` (token) → user object *(configured, not yet used)*
`POST /api/auth/password/reset/` → `{ "email": "…" }` *(configured; the UI is a placeholder)*

### Orders (token required)

`POST /api/orders/`
```json
{
  "client_reference": "3f1c…-uuid",
  "customer": { "full_name": "Asha Rao", "email": "asha@example.com", "phone": "+91 98765 43210" },
  "shipping_address": { "address_line1": "12 MG Road", "address_line2": "",
                        "city": "Bengaluru", "state": "Karnataka",
                        "postal_code": "560038", "country": "IN" },
  "payment_method": "cod",
  "notes": "",
  "items": [ { "product_id": 101, "quantity": 2, "unit_price": 7999 } ],
  "client_totals": { "currency": "INR", "subtotal": 15998, "shipping": 0, "total": 15998 }
}
```
The backend must:
- recalculate prices, shipping and stock from its own database (`unit_price` and `client_totals` are for reference only);
- treat a repeated `client_reference` as the same order;
- accept only `payment_method: "cod"` until a payment gateway exists.

Shipping rule used by the frontend: free at or above ₹999, otherwise ₹99.

→ `201` order object (the frontend shows "Order confirmed" **only** when this includes an `id`):
```json
{ "id": 42, "order_number": "NC-000042", "status": "pending",
  "created_at": "2026-12-05T07:00:00Z", "payment_method": "cod",
  "customer": { "full_name": "Asha Rao", "email": "asha@example.com", "phone": "+91 98765 43210" },
  "shipping_address": { "address_line1": "12 MG Road", "address_line2": "", "city": "Bengaluru",
                        "state": "Karnataka", "postal_code": "560038", "country": "IN" },
  "notes": "",
  "items": [ { "product_id": 101, "product_name": "Wireless Noise-Cancelling Headphones",
               "image": "https://…", "quantity": 2, "unit_price": "7999.00", "line_total": "15998.00" } ],
  "subtotal": "15998.00", "shipping": "0.00", "total": "15998.00" }
```
`GET /api/orders/` → list of the current user's orders (same shape, newest first)
`GET /api/orders/{id}/` → one order (`404` if it isn't the user's)

Status values with styled badges: `pending`, `confirmed`, `processing`, `shipped`, `delivered`, `cancelled`.

## Known limitations

- No backend yet. Everything runs in demo mode until `API.ENABLED` is `true`.
- Forgot password is UI-only. Terms of Service and Privacy Policy pages don't exist.
- Online payment is intentionally unavailable (no gateway).
- The cart lives in LocalStorage only. `ENDPOINTS.CART` is reserved for a future server-side cart.
- Search and filtering run in the browser over the full product list. Use server-side `?search=` for large catalogues.
- Sample product images load from Unsplash (internet required). Failures fall back to `images/placeholder.svg`.
- The auth token is kept in Web Storage. For production, prefer httpOnly cookies with CSRF protection.
