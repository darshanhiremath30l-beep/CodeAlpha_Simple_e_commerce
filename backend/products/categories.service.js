const { getDb } = require("../config/db");
const { resolveMediaUrl } = require("../middleware/upload");
const AppError = require("../utils/AppError");

function formatCategory(row, req = null) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || "",
    image: resolveMediaUrl(req, row.image_url),
    product_count: Number(row.product_count || 0),
  };
}

function listCategories(req = null) {
  const rows = getDb()
    .prepare(
      `SELECT c.id, c.slug, c.name, c.description, c.image_url,
              COUNT(CASE WHEN p.is_active = 1 THEN 1 END) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       GROUP BY c.id
       ORDER BY c.id ASC`
    )
    .all();
  return rows.map((row) => formatCategory(row, req));
}

function getCategoryBySlug(slug, req = null) {
  const row = getDb()
    .prepare(
      `SELECT c.id, c.slug, c.name, c.description, c.image_url,
              COUNT(CASE WHEN p.is_active = 1 THEN 1 END) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id = c.id
       WHERE c.slug = ?
       GROUP BY c.id`
    )
    .get(slug);
  if (!row) {
    throw new AppError("Not found.", 404, { detail: "Not found." });
  }
  return formatCategory(row, req);
}

module.exports = { listCategories, getCategoryBySlug, formatCategory };
