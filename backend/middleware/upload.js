const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");
const env = require("../config/env");
const AppError = require("../utils/AppError");

const ALLOWED_MIME_TYPES = new Map([
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);

function sanitizeSegment(value, fallback = "general") {
  const clean = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return clean || fallback;
}

function createImageUploader(type = "products") {
  const storage = multer.diskStorage({
    destination(req, _file, cb) {
      const categoryFolder =
        type === "products"
          ? sanitizeSegment(req.body.category_slug || req.body.category || "general")
          : "";
      const targetDir = categoryFolder
        ? path.join(env.mediaDir, type, categoryFolder)
        : path.join(env.mediaDir, type);
      fs.mkdirSync(targetDir, { recursive: true });
      cb(null, targetDir);
    },
    filename(_req, file, cb) {
      const ext = ALLOWED_MIME_TYPES.get(file.mimetype) || path.extname(file.originalname).toLowerCase() || ".jpg";
      const token = crypto.randomBytes(6).toString("hex");
      cb(null, `${Date.now()}-${token}${ext}`);
    },
  });

  const fileFilter = (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(
        new AppError("Invalid image file type.", 400, {
          fieldErrors: { image: ["Only JPG, PNG, and WebP images are allowed."] },
        })
      );
    }
    return cb(null, true);
  };

  return multer({
    storage,
    fileFilter,
    limits: {
      fileSize: env.maxFileSizeBytes,
      files: 1,
    },
  });
}

function toMediaPath(absoluteFilePath) {
  const rel = path.relative(env.mediaDir, absoluteFilePath).replace(/\\/g, "/");
  return `/media/${rel}`;
}

function resolveMediaUrl(req, storedPath) {
  if (!storedPath) return null;
  if (/^https?:\/\//i.test(storedPath)) return storedPath;
  const normalized = storedPath.startsWith("/") ? storedPath : `/${storedPath}`;
  if (!req) return normalized;
  return `${req.protocol}://${req.get("host")}${normalized}`;
}

function removeMediaFile(storedPath) {
  if (!storedPath || !storedPath.startsWith("/media/")) return;
  const relative = storedPath.replace(/^\/media\//, "");
  const resolved = path.resolve(env.mediaDir, relative);
  if (!resolved.startsWith(env.mediaDir)) return;
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
  } catch (_) {
    // non-fatal cleanup
  }
}

module.exports = {
  uploadProductImage: createImageUploader("products").single("image"),
  uploadCategoryImage: createImageUploader("categories").single("image"),
  toMediaPath,
  resolveMediaUrl,
  removeMediaFile,
  sanitizeSegment,
};
