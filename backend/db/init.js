const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const env = require("../config/env");
const { getDb } = require("../config/db");

function splitName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" "),
  };
}

/**
 * Applies the SQLite schema and seeds the configured admin user if absent.
 */
function initializeDatabase() {
  const db = getDb();
  const schemaPath = path.join(__dirname, "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf8");
  db.exec(schema);

  const productCols = db.prepare("PRAGMA table_info(products)").all();
  if (!productCols.some((c) => c.name === "images_json")) {
    db.exec("ALTER TABLE products ADD COLUMN images_json TEXT;");
  }

  if (env.admin.email && env.admin.password) {
    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(env.admin.email);
    if (!existing) {
      const { firstName, lastName } = splitName(env.admin.name);
      const passwordHash = bcrypt.hashSync(env.admin.password, 12);
      db.prepare(
        `INSERT INTO users (full_name, first_name, last_name, email, phone, password_hash, role)
         VALUES (?, ?, ?, ?, '', ?, 'admin')`
      ).run(env.admin.name, firstName, lastName, env.admin.email, passwordHash);
    }
  }

  return db;
}

if (require.main === module) {
  initializeDatabase();
  console.log(`Database initialized at ${env.dbPath}`);
}

module.exports = { initializeDatabase, splitName };
