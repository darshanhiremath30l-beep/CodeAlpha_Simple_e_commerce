const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const env = require("./env");

let instance = null;

/**
 * Returns the shared SQLite DatabaseSync connection with foreign keys and WAL enabled.
 */
function getDb() {
  if (instance) return instance;

  const dir = path.dirname(env.dbPath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(env.dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");

  instance = db;
  return instance;
}

/**
 * Runs a callback inside an atomic SQLite IMMEDIATE transaction.
 */
function transaction(fn) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn(db);
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch (_) {
      // ignore rollback failure if connection is already rolled back
    }
    throw err;
  }
}

function closeDb() {
  if (instance) {
    instance.close();
    instance = null;
  }
}

module.exports = { getDb, transaction, closeDb };
