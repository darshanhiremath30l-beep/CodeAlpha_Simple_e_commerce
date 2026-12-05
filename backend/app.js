const path = require("node:path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const env = require("./config/env");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");
const authRoutes = require("./users/users.routes");
const categoryRoutes = require("./products/categories.routes");
const productRoutes = require("./products/products.routes");
const cartRoutes = require("./cart/cart.routes");
const orderRoutes = require("./orders/orders.routes");
const newsletterRoutes = require("./orders/newsletter.routes");
const adminRoutes = require("./admin/admin.routes");

function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (env.corsOrigins === "*" || !origin) return callback(null, true);
        if (Array.isArray(env.corsOrigins) && env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        if (
          !env.isProd &&
          (origin === "null" || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin))
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { detail: "Too many requests. Please wait a moment and try again." },
  });
  app.use("/api", apiLimiter);

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // API feature routers
  app.use("/api/auth", authRoutes);
  app.use("/api/categories", categoryRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/cart", cartRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/newsletter", newsletterRoutes);
  app.use("/api/admin", adminRoutes);

  // Static media uploads & product-images-main dataset
  app.use("/media", express.static(env.mediaDir, { maxAge: "1d" }));
  app.use(
    "/product-images",
    express.static(path.join(env.projectRoot, "product-images-main", "product-images-main"), { maxAge: "1d" })
  );

  // Serve existing frontend static files
  app.use(express.static(env.frontendDir));

  // API 404 & global error handling
  app.use("/api", notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
