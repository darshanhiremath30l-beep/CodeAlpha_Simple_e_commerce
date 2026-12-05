const path = require("node:path");
const dotenv = require("dotenv");

const BACKEND_ROOT = path.resolve(__dirname, "..");
dotenv.config({ path: path.join(BACKEND_ROOT, ".env") });

function parseOrigins(raw) {
  if (!raw || raw.trim() === "*") return "*";
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

const nodeEnv = process.env.NODE_ENV || "development";
const jwtSecret = process.env.JWT_SECRET || "";

if (!jwtSecret) {
  throw new Error("Missing required environment variable: JWT_SECRET");
}
if (nodeEnv === "production" && jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters in production");
}

const port = Number.parseInt(process.env.PORT || "5000", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`);
}

const maxFileSizeMb = Number.parseFloat(process.env.MAX_FILE_SIZE_MB || "5");

const env = Object.freeze({
  nodeEnv,
  isProd: nodeEnv === "production",
  port,
  backendRoot: BACKEND_ROOT,
  projectRoot: path.resolve(BACKEND_ROOT, ".."),
  frontendDir: path.resolve(BACKEND_ROOT, "..", "frontend"),
  dbPath: path.resolve(BACKEND_ROOT, process.env.DB_PATH || "./data/novacart.db"),
  mediaDir: path.resolve(BACKEND_ROOT, process.env.MEDIA_DIR || "../media"),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
  maxFileSizeBytes: Math.round((Number.isFinite(maxFileSizeMb) && maxFileSizeMb > 0 ? maxFileSizeMb : 5) * 1024 * 1024),
  admin: Object.freeze({
    name: (process.env.ADMIN_NAME || "NovaCart Admin").trim(),
    email: (process.env.ADMIN_EMAIL || "").trim().toLowerCase(),
    password: process.env.ADMIN_PASSWORD || "",
  }),
});

module.exports = env;
