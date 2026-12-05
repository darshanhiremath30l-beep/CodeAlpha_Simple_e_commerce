const multer = require("multer");
const env = require("../config/env");
const AppError = require("../utils/AppError");

function notFoundHandler(req, _res, next) {
  next(new AppError("Not found.", 404, { detail: "Not found." }));
}

function formatAppError(err) {
  if (err.fieldErrors && Object.keys(err.fieldErrors).length > 0) {
    return err.fieldErrors;
  }
  if (Array.isArray(err.nonFieldErrors) && err.nonFieldErrors.length > 0) {
    return { non_field_errors: err.nonFieldErrors };
  }
  return { detail: err.detail || err.message || "Request failed." };
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? `Image must be smaller than ${Math.round(env.maxFileSizeBytes / (1024 * 1024))}MB.`
        : err.message;
    return res.status(400).json({ image: [message] });
  }

  if (err instanceof AppError) {
    return res.status(err.status).json(formatAppError(err));
  }

  if (err && (err.code === "ERR_SQLITE_ERROR" || String(err.message || "").includes("UNIQUE constraint failed"))) {
    if (String(err.message || "").includes("UNIQUE constraint failed")) {
      return res.status(409).json({ detail: "A record with this value already exists." });
    }
    return res.status(400).json({ detail: "Invalid database request." });
  }

  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ detail: "Invalid JSON payload." });
  }

  if (!env.isProd) {
    console.error("[NovaCart Error]", err);
  }

  return res.status(500).json({
    detail: "An unexpected server error occurred. Please try again shortly.",
  });
}

module.exports = { notFoundHandler, errorHandler };
