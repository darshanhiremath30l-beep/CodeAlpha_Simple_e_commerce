const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { getDb } = require("../config/db");
const { splitName } = require("../db/init");
const AppError = require("../utils/AppError");

// Precomputed dummy hash used when email is not found to keep login timing uniform
const DUMMY_HASH = bcrypt.hashSync("novacart-timing-padding-secret", 10);

function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    first_name: row.first_name,
    last_name: row.last_name,
    phone: row.phone,
    role: row.role,
  };
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      tokenVersion: user.token_version,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

function register({ full_name, email, phone = "", password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(normalizedEmail);
  if (existing) {
    throw new AppError("Registration failed.", 400, {
      fieldErrors: { email: ["A user with this email already exists."] },
    });
  }

  const cleanName = full_name.trim();
  const { firstName, lastName } = splitName(cleanName);
  const passwordHash = bcrypt.hashSync(password, 12);

  const result = db
    .prepare(
      `INSERT INTO users (full_name, first_name, last_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, ?, ?, 'customer')`
    )
    .run(cleanName, firstName, lastName, normalizedEmail, phone.trim(), passwordHash);

  const user = db
    .prepare(
      "SELECT id, full_name, first_name, last_name, email, phone, role, token_version FROM users WHERE id = ?"
    )
    .get(result.lastInsertRowid);

  return {
    token: signToken(user),
    user: toPublicUser(user),
  };
}

function login({ email, password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  const user = db
    .prepare(
      "SELECT id, full_name, first_name, last_name, email, phone, password_hash, role, token_version FROM users WHERE email = ?"
    )
    .get(normalizedEmail);

  const hashToCheck = user ? user.password_hash : DUMMY_HASH;
  const passwordMatches = bcrypt.compareSync(password, hashToCheck);

  if (!user || !passwordMatches) {
    throw new AppError("Unable to log in with provided credentials.", 400, {
      nonFieldErrors: ["Unable to log in with provided credentials."],
    });
  }

  return {
    token: signToken(user),
    user: toPublicUser(user),
  };
}

function logout(userId) {
  getDb()
    .prepare(
      "UPDATE users SET token_version = token_version + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
    )
    .run(userId);
}

function getCurrentUser(userId) {
  const user = getDb()
    .prepare("SELECT id, full_name, first_name, last_name, email, phone, role FROM users WHERE id = ?")
    .get(userId);
  if (!user) throw new AppError("User not found.", 404);
  return toPublicUser(user);
}

module.exports = { register, login, logout, getCurrentUser, toPublicUser };
