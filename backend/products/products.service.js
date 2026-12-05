const { getDb } = require("../config/db");
const { resolveMediaUrl } = require("../middleware/upload");
const AppError = require("../utils/AppError");

const SORT_SQL = {
  featured: "p.is_featured DESC, p.rating DESC, p.id ASC",
  "price-asc": "p.price ASC, p.id ASC",
  "price-desc": "p.price DESC, p.id ASC",
  "name-asc": "p.name COLLATE NOCASE ASC, p.id ASC",
  "name-desc": "p.name COLLATE NOCASE DESC, p.id ASC",
  "rating-desc": "p.rating DESC, p.review_count DESC, p.id ASC",
  newest: "p.created_at DESC, p.id DESC",
};

function escapeLike(term) {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function parseImagesList(row, req) {
  let rawList = [];
  if (row.images_json) {
    try {
      const parsed = JSON.parse(row.images_json);
      if (Array.isArray(parsed)) rawList = parsed;
    } catch (_) {
      rawList = [];
    }
  }
  if (!rawList.length && row.image_url) {
    rawList = [row.image_url];
  }
  return rawList.map((p) => resolveMediaUrl(req, p)).filter(Boolean);
}

function formatProduct(row, req = null) {
  const images = parseImagesList(row, req);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    category: row.category_slug,
    category_id: row.category_id,
    category_name: row.category_name,
    price: Number(row.price),
    original_price: row.original_price === null ? null : Number(row.original_price),
    rating: Number(row.rating),
    review_count: Number(row.review_count),
    stock: Number(row.stock),
    is_featured: Boolean(row.is_featured),
    badge: row.badge || null,
    image: resolveMediaUrl(req, row.image_url) || images[0] || null,
    images,
    description: row.description || "",
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
  };
}

function buildFilterWhere(query = {}, includeInactive = false) {
  const conditions = [];
  const params = [];

  if (!includeInactive) {
    conditions.push("p.is_active = 1");
  }

  const category = String(query.category || "").trim().toLowerCase();
  if (category && category !== "all") {
    conditions.push("c.slug = ?");
    params.push(category);
  }

  const featured = String(query.featured || "").trim().toLowerCase();
  if (featured === "true" || featured === "1") {
    conditions.push("p.is_featured = 1");
  }

  const inStock = String(query.in_stock || "").trim().toLowerCase();
  if (inStock === "true" || inStock === "1") {
    conditions.push("p.stock > 0");
  }

  if (query.min_price !== undefined && query.min_price !== "") {
    const min = Number(query.min_price);
    if (Number.isFinite(min)) {
      conditions.push("p.price >= ?");
      params.push(min);
    }
  }

  if (query.max_price !== undefined && query.max_price !== "") {
    const max = Number(query.max_price);
    if (Number.isFinite(max)) {
      conditions.push("p.price <= ?");
      params.push(max);
    }
  }

  const searchRaw = String(query.q ?? query.search ?? "").trim().toLowerCase();
  if (searchRaw) {
    const terms = searchRaw.split(/\s+/).filter(Boolean).slice(0, 8);
    for (const term of terms) {
      const pattern = `%${escapeLike(term)}%`;
      conditions.push(
        "(LOWER(p.name) LIKE ? ESCAPE '\\' OR LOWER(p.description) LIKE ? ESCAPE '\\' OR LOWER(c.name) LIKE ? ESCAPE '\\' OR LOWER(c.slug) LIKE ? ESCAPE '\\')"
      );
      params.push(pattern, pattern, pattern, pattern);
    }
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereClause, params };
}

function listProducts(query = {}, req = null, { includeInactive = false } = {}) {
  const db = getDb();
  const { whereClause, params } = buildFilterWhere(query, includeInactive);
  const sortKey = Object.prototype.hasOwnProperty.call(SORT_SQL, query.sort) ? query.sort : "featured";
  const orderBy = SORT_SQL[sortKey];

  const baseFrom = `
    FROM products p
    INNER JOIN categories c ON c.id = p.category_id
    ${whereClause}
  `;

  const hasPagination = query.page !== undefined || query.limit !== undefined;
  if (!hasPagination) {
    const rows = db
      .prepare(
        `SELECT p.*, c.slug AS category_slug, c.name AS category_name
         ${baseFrom}
         ORDER BY ${orderBy}`
      )
      .all(...params);
    return rows.map((row) => formatProduct(row, req));
  }

  const page = Math.max(1, Number.parseInt(query.page || "1", 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit || "24", 10) || 24));
  const offset = (page - 1) * limit;

  const totalRow = db.prepare(`SELECT COUNT(*) AS total ${baseFrom}`).get(...params);
  const count = Number(totalRow.total || 0);

  const rows = db
    .prepare(
      `SELECT p.*, c.slug AS category_slug, c.name AS category_name
       ${baseFrom}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  const buildPageUrl = (targetPage) => {
    if (!req) return null;
    const url = new URL(`${req.protocol}://${req.get("host")}${req.baseUrl}${req.path}`);
    Object.entries(req.query).forEach(([k, v]) => {
      if (k !== "page" && v !== undefined) url.searchParams.set(k, String(v));
    });
    url.searchParams.set("page", String(targetPage));
    url.searchParams.set("limit", String(limit));
    return url.toString();
  };

  return {
    count,
    next: offset + rows.length < count ? buildPageUrl(page + 1) : null,
    previous: page > 1 ? buildPageUrl(page - 1) : null,
    results: rows.map((row) => formatProduct(row, req)),
  };
}

function getProductById(id, req = null, { includeInactive = false } = {}) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 1) {
    throw new AppError("Not found.", 404, { detail: "Not found." });
  }

  const row = getDb()
    .prepare(
      `SELECT p.*, c.slug AS category_slug, c.name AS category_name
       FROM products p
       INNER JOIN categories c ON c.id = p.category_id
       WHERE p.id = ? ${includeInactive ? "" : "AND p.is_active = 1"}`
    )
    .get(numericId);

  if (!row) {
    throw new AppError("Not found.", 404, { detail: "Not found." });
  }
  return formatProduct(row, req);
}

module.exports = { listProducts, getProductById, formatProduct };
