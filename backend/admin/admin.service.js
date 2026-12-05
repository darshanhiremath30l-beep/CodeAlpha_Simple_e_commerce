const { getDb, transaction } = require("../config/db");
const { removeMediaFile, toMediaPath } = require("../middleware/upload");
const { formatCategory } = require("../products/categories.service");
const { listProducts, getProductById, formatProduct } = require("../products/products.service");
const { formatOrder } = require("../orders/orders.service");
const AppError = require("../utils/AppError");

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function getDashboardStats() {
  const db = getDb();
  const usersCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'customer'").get().count;
  const categoriesCount = db.prepare("SELECT COUNT(*) AS count FROM categories").get().count;
  const productsStats = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN is_active = 1 AND stock <= 5 THEN 1 ELSE 0 END) AS low_stock
       FROM products`
    )
    .get();
  const orderStats = db
    .prepare(
      `SELECT COUNT(*) AS total_orders,
              COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total ELSE 0 END), 0) AS total_revenue
       FROM orders`
    )
    .get();
  const statusRows = db
    .prepare("SELECT status, COUNT(*) AS count FROM orders GROUP BY status")
    .all();

  const ordersByStatus = {};
  for (const row of statusRows) {
    ordersByStatus[row.status] = Number(row.count);
  }

  return {
    customers: Number(usersCount),
    categories: Number(categoriesCount),
    products: {
      total: Number(productsStats.total || 0),
      active: Number(productsStats.active || 0),
      low_stock: Number(productsStats.low_stock || 0),
    },
    orders: {
      total: Number(orderStats.total_orders || 0),
      revenue: Number(orderStats.total_revenue || 0),
      by_status: ordersByStatus,
    },
  };
}

/* ---------- Categories ---------- */
function createCategory(data, file, req) {
  const db = getDb();
  const name = data.name.trim();
  const slug = slugify(data.slug || name);
  if (!slug) {
    throw new AppError("Invalid category slug.", 400, { fieldErrors: { slug: ["Valid slug is required."] } });
  }

  const existing = db.prepare("SELECT id FROM categories WHERE slug = ?").get(slug);
  if (existing) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Category already exists.", 400, {
      fieldErrors: { slug: ["A category with this slug already exists."] },
    });
  }

  const imageUrl = file ? toMediaPath(file.path) : data.image_url || null;
  const result = db
    .prepare("INSERT INTO categories (slug, name, description, image_url) VALUES (?, ?, ?, ?)")
    .run(slug, name, (data.description || "").trim(), imageUrl);

  const row = db
    .prepare(
      `SELECT c.*, 0 AS product_count FROM categories c WHERE c.id = ?`
    )
    .get(result.lastInsertRowid);
  return formatCategory(row, req);
}

function updateCategory(id, data, file, req) {
  const db = getDb();
  const catId = Number(id);
  const existing = db.prepare("SELECT * FROM categories WHERE id = ?").get(catId);
  if (!existing) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Category not found.", 404, { detail: "Not found." });
  }

  const nextName = data.name !== undefined ? data.name.trim() : existing.name;
  const nextSlug = data.slug !== undefined ? slugify(data.slug) : existing.slug;
  if (!nextSlug) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Invalid slug.", 400, { fieldErrors: { slug: ["Valid slug is required."] } });
  }

  if (nextSlug !== existing.slug) {
    const conflict = db.prepare("SELECT id FROM categories WHERE slug = ? AND id != ?").get(nextSlug, catId);
    if (conflict) {
      if (file) removeMediaFile(toMediaPath(file.path));
      throw new AppError("Slug conflict.", 400, {
        fieldErrors: { slug: ["Another category already uses this slug."] },
      });
    }
  }

  const nextImage = file ? toMediaPath(file.path) : data.image_url !== undefined ? data.image_url : existing.image_url;
  const nextDesc = data.description !== undefined ? data.description.trim() : existing.description;

  db.prepare(
    `UPDATE categories
     SET slug = ?, name = ?, description = ?, image_url = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  ).run(nextSlug, nextName, nextDesc, nextImage, catId);

  if (file && existing.image_url && existing.image_url !== nextImage) {
    removeMediaFile(existing.image_url);
  }

  const updated = db
    .prepare(
      `SELECT c.*, COUNT(CASE WHEN p.is_active = 1 THEN 1 END) AS product_count
       FROM categories c LEFT JOIN products p ON p.category_id = c.id
       WHERE c.id = ? GROUP BY c.id`
    )
    .get(catId);
  return formatCategory(updated, req);
}

function deleteCategory(id) {
  const db = getDb();
  const catId = Number(id);
  const existing = db.prepare("SELECT * FROM categories WHERE id = ?").get(catId);
  if (!existing) {
    throw new AppError("Category not found.", 404, { detail: "Not found." });
  }
  const linked = db.prepare("SELECT COUNT(*) AS count FROM products WHERE category_id = ?").get(catId).count;
  if (linked > 0) {
    throw new AppError("Cannot delete a category that still has products.", 409, {
      detail: `Reassign or delete the ${linked} product(s) in this category first.`,
    });
  }
  db.prepare("DELETE FROM categories WHERE id = ?").run(catId);
  if (existing.image_url) removeMediaFile(existing.image_url);
}

/* ---------- Products ---------- */
function resolveCategoryId(db, data) {
  if (data.category_id !== undefined && data.category_id !== "") {
    const cat = db.prepare("SELECT id FROM categories WHERE id = ?").get(Number(data.category_id));
    if (cat) return cat.id;
  }
  const slug = String(data.category || data.category_slug || "").trim().toLowerCase();
  if (slug) {
    const cat = db.prepare("SELECT id FROM categories WHERE slug = ?").get(slug);
    if (cat) return cat.id;
  }
  throw new AppError("Category not found.", 400, {
    fieldErrors: { category: ["Select a valid category."] },
  });
}

function createProduct(data, file, req) {
  const db = getDb();
  let categoryId;
  try {
    categoryId = resolveCategoryId(db, data);
  } catch (err) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw err;
  }

  const name = data.name.trim();
  const baseSlug = slugify(data.slug || name) || "product";
  let slug = baseSlug;
  if (db.prepare("SELECT id FROM products WHERE slug = ?").get(slug)) {
    slug = `${baseSlug}-${Date.now().toString(36)}`;
  }

  const price = Number(data.price);
  const originalPrice =
    data.original_price === undefined || data.original_price === null || data.original_price === ""
      ? null
      : Number(data.original_price);
  const stock = Number.parseInt(data.stock ?? "0", 10);
  const isFeatured = data.is_featured === true || data.is_featured === "true" || data.is_featured === "1" ? 1 : 0;
  const isActive = data.is_active === false || data.is_active === "false" || data.is_active === "0" ? 0 : 1;
  const imageUrl = file ? toMediaPath(file.path) : data.image_url || null;

  const result = db
    .prepare(
      `INSERT INTO products (
         category_id, name, slug, description, price, original_price,
         stock, is_featured, badge, image_url, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      categoryId,
      name,
      slug,
      (data.description || "").trim(),
      price,
      originalPrice,
      stock,
      isFeatured,
      data.badge ? String(data.badge).trim() : null,
      imageUrl,
      isActive
    );

  return getProductById(result.lastInsertRowid, req, { includeInactive: true });
}

function updateProduct(id, data, file, req) {
  const db = getDb();
  const prodId = Number(id);
  const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(prodId);
  if (!existing) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Product not found.", 404, { detail: "Not found." });
  }

  let categoryId = existing.category_id;
  if (data.category_id !== undefined || data.category !== undefined || data.category_slug !== undefined) {
    try {
      categoryId = resolveCategoryId(db, data);
    } catch (err) {
      if (file) removeMediaFile(toMediaPath(file.path));
      throw err;
    }
  }

  const nextName = data.name !== undefined ? data.name.trim() : existing.name;
  const nextSlug = data.slug !== undefined ? slugify(data.slug) : existing.slug;
  if (!nextSlug) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Invalid slug.", 400, { fieldErrors: { slug: ["Valid slug is required."] } });
  }
  if (nextSlug !== existing.slug && db.prepare("SELECT id FROM products WHERE slug = ? AND id != ?").get(nextSlug, prodId)) {
    if (file) removeMediaFile(toMediaPath(file.path));
    throw new AppError("Slug conflict.", 400, { fieldErrors: { slug: ["Slug already exists."] } });
  }

  const nextPrice = data.price !== undefined ? Number(data.price) : existing.price;
  const nextOriginalPrice =
    data.original_price === undefined
      ? existing.original_price
      : data.original_price === null || data.original_price === ""
        ? null
        : Number(data.original_price);
  const nextStock = data.stock !== undefined ? Number.parseInt(data.stock, 10) : existing.stock;
  const nextFeatured =
    data.is_featured === undefined
      ? existing.is_featured
      : data.is_featured === true || data.is_featured === "true" || data.is_featured === "1"
        ? 1
        : 0;
  const nextActive =
    data.is_active === undefined
      ? existing.is_active
      : data.is_active === false || data.is_active === "false" || data.is_active === "0"
        ? 0
        : 1;
  const nextBadge = data.badge === undefined ? existing.badge : data.badge ? String(data.badge).trim() : null;
  const nextDesc = data.description !== undefined ? data.description.trim() : existing.description;
  const nextImage = file ? toMediaPath(file.path) : data.image_url !== undefined ? data.image_url : existing.image_url;

  db.prepare(
    `UPDATE products SET
       category_id = ?, name = ?, slug = ?, description = ?, price = ?, original_price = ?,
       stock = ?, is_featured = ?, badge = ?, image_url = ?, is_active = ?,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  ).run(
    categoryId,
    nextName,
    nextSlug,
    nextDesc,
    nextPrice,
    nextOriginalPrice,
    nextStock,
    nextFeatured,
    nextBadge,
    nextImage,
    nextActive,
    prodId
  );

  if (file && existing.image_url && existing.image_url !== nextImage) {
    removeMediaFile(existing.image_url);
  }

  return getProductById(prodId, req, { includeInactive: true });
}

function deleteProduct(id) {
  const db = getDb();
  const prodId = Number(id);
  const existing = db.prepare("SELECT * FROM products WHERE id = ?").get(prodId);
  if (!existing) {
    throw new AppError("Product not found.", 404, { detail: "Not found." });
  }

  const orderedCount = db.prepare("SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?").get(prodId).count;
  if (orderedCount > 0) {
    // Preserve order history integrity by deactivating rather than hard-deleting
    db.prepare(
      "UPDATE products SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
    ).run(prodId);
    return { archived: true };
  }

  db.prepare("DELETE FROM products WHERE id = ?").run(prodId);
  if (existing.image_url) removeMediaFile(existing.image_url);
  return { deleted: true };
}

/* ---------- Orders & Users ---------- */
function listAllOrders(query = {}, req = null) {
  const db = getDb();
  const status = String(query.status || "").trim().toLowerCase();
  const sql = status
    ? "SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC, id DESC"
    : "SELECT * FROM orders ORDER BY created_at DESC, id DESC";
  const rows = status ? db.prepare(sql).all(status) : db.prepare(sql).all();
  const itemStmt = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC");
  return rows.map((row) => formatOrder(row, itemStmt.all(row.id), req));
}

function updateOrderStatus(orderId, newStatus, req = null) {
  const id = Number(orderId);
  return transaction((db) => {
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    if (!order) {
      throw new AppError("Order not found.", 404, { detail: "Not found." });
    }

    if (order.status !== newStatus) {
      // Restore stock when an active order is cancelled; re-deduct if un-cancelled
      if (order.status !== "cancelled" && newStatus === "cancelled") {
        const items = db.prepare("SELECT product_id, quantity FROM order_items WHERE order_id = ?").all(id);
        const restoreStmt = db.prepare(
          "UPDATE products SET stock = stock + ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
        );
        for (const item of items) {
          if (item.product_id) restoreStmt.run(item.quantity, item.product_id);
        }
      }

      db.prepare(
        "UPDATE orders SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
      ).run(newStatus, id);
    }

    const updated = db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    const itemRows = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC").all(id);
    return formatOrder(updated, itemRows, req);
  });
}

function listUsers() {
  return getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.first_name, u.last_name, u.email, u.phone, u.role, u.created_at,
              COUNT(o.id) AS order_count
       FROM users u
       LEFT JOIN orders o ON o.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    )
    .all()
    .map((u) => ({
      id: u.id,
      full_name: u.full_name,
      first_name: u.first_name,
      last_name: u.last_name,
      email: u.email,
      phone: u.phone,
      role: u.role,
      order_count: Number(u.order_count || 0),
      created_at: u.created_at,
    }));
}

module.exports = {
  getDashboardStats,
  createCategory,
  updateCategory,
  deleteCategory,
  listProducts: (query, req) => listProducts(query, req, { includeInactive: true }),
  createProduct,
  updateProduct,
  deleteProduct,
  listAllOrders,
  updateOrderStatus,
  listUsers,
  formatProduct,
};
