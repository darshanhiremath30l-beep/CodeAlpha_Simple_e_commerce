const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { getDb } = require("../config/db");
const AppError = require("../utils/AppError");

const USER_SELECT =
  "SELECT id, full_name, first_name, last_name, email, phone, role, token_version FROM users WHERE id = ?";

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^(?:Bearer|Token)\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function resolveUserFromToken(token) {
  const payload = jwt.verify(token, env.jwtSecret);
  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId < 1) {
    throw new AppError("Invalid authentication token.", 401);
  }
  const user = getDb().prepare(USER_SELECT).get(userId);
  if (!user || user.token_version !== payload.tokenVersion) {
    throw new AppError("Session expired. Please log in again.", 401);
  }
  return user;
}

function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError("Authentication credentials were not provided.", 401));
  }
  try {
    req.user = resolveUserFromToken(token);
    return next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(new AppError("Invalid or expired token. Please log in again.", 401));
  }
}

function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    req.user = resolveUserFromToken(token);
  } catch (_) {
    req.user = null;
  }
  return next();
}

function requireAdmin(req, _res, next) {
  if (!req.user) {
    return next(new AppError("Authentication credentials were not provided.", 401));
  }
  if (req.user.role !== "admin") {
    return next(new AppError("You do not have permission to perform this action.", 403));
  }
  return next();
}

module.exports = { authenticate, optionalAuth, requireAdmin };
