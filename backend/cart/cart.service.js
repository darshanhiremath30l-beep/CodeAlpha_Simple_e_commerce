const { getDb, transaction } = require("../config/db");
const { resolveMediaUrl } = require("../middleware/upload");
const AppError = require("../utils/AppError");

const SHIPPING_FREE_THRESHOLD = 999;
const SHIPPING_FEE = 99;

function calculateTotals(items) {
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const shipping = subtotal === 0 || subtotal >= SHIPPING_FREE_THRESHOLD ? 0 : SHIPPING_FEE;
  return {
    item_count: itemCount,
    subtotal,
    shipping,
    total: subtotal + shipping,
    amount_to_free_shipping: subtotal > 0 && shipping > 0 ? SHIPPING_FREE_THRESHOLD - subtotal : 0,
  };
}

function getCart(userId, req = null) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ci.id AS cart_item_id, ci.product_id, ci.quantity,
              p.name, p.slug, p.price, p.original_price, p.stock, p.image_url, p.is_active,
              c.slug AS category_slug, c.name AS category_name
       FROM cart_items ci
       LEFT JOIN products p ON p.id = ci.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ci.user_id = ?
       ORDER BY ci.created_at ASC`
    )
    .all(userId);

  const removed = [];
  const adjusted = [];
  const items = [];

  const deleteStmt = db.prepare("DELETE FROM cart_items WHERE id = ?");
  const updateStmt = db.prepare(
    "UPDATE cart_items SET quantity = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
  );

  for (const row of rows) {
    if (!row.name || !row.is_active || row.stock < 1) {
      deleteStmt.run(row.cart_item_id);
      removed.push(row.name || `Product #${row.product_id}`);
      continue;
    }

    let quantity = Number(row.quantity);
    if (quantity > row.stock) {
      quantity = row.stock;
      updateStmt.run(quantity, row.cart_item_id);
      adjusted.push(row.name);
    }

    const unitPrice = Number(row.price);
    const lineTotal = unitPrice * quantity;
    items.push({
      product_id: row.product_id,
      quantity,
      unit_price: unitPrice,
      line_total: lineTotal,
      product: {
        id: row.product_id,
        name: row.name,
        slug: row.slug,
        category: row.category_slug,
        category_name: row.category_name,
        price: unitPrice,
        original_price: row.original_price === null ? null : Number(row.original_price),
        stock: Number(row.stock),
        image: resolveMediaUrl(req, row.image_url),
      },
    });
  }

  return {
    items,
    removed,
    adjusted,
    totals: calculateTotals(items),
  };
}

function loadActiveProduct(db, productId) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError("Invalid product.", 400, { fieldErrors: { product_id: ["Enter a valid product ID."] } });
  }
  const product = db
    .prepare("SELECT id, name, stock, is_active FROM products WHERE id = ? AND is_active = 1")
    .get(id);
  if (!product) {
    throw new AppError("Product not found.", 404, { detail: "Product not found." });
  }
  if (product.stock < 1) {
    throw new AppError("This product is out of stock.", 400, {
      fieldErrors: { quantity: ["This product is currently out of stock."] },
    });
  }
  return product;
}

function addItem(userId, productId, quantity = 1, req = null) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1) {
    throw new AppError("Invalid quantity.", 400, {
      fieldErrors: { quantity: ["Quantity must be a positive integer."] },
    });
  }

  transaction((db) => {
    const product = loadActiveProduct(db, productId);
    const existing = db
      .prepare("SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?")
      .get(userId, product.id);
    const nextQty = (existing ? Number(existing.quantity) : 0) + qty;

    if (nextQty > product.stock) {
      throw new AppError("Requested quantity exceeds available stock.", 400, {
        fieldErrors: {
          quantity: [`Only ${product.stock} unit(s) of ${product.name} are available.`],
        },
      });
    }

    if (existing) {
      db.prepare(
        "UPDATE cart_items SET quantity = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?"
      ).run(nextQty, existing.id);
    } else {
      db.prepare("INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)").run(
        userId,
        product.id,
        nextQty
      );
    }
  });

  return getCart(userId, req);
}

function setItemQuantity(userId, productId, quantity, req = null) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 0) {
    throw new AppError("Invalid quantity.", 400, {
      fieldErrors: { quantity: ["Quantity must be 0 or greater."] },
    });
  }

  if (qty === 0) {
    return removeItem(userId, productId, req);
  }

  transaction((db) => {
    const product = loadActiveProduct(db, productId);
    if (qty > product.stock) {
      throw new AppError("Requested quantity exceeds available stock.", 400, {
        fieldErrors: {
          quantity: [`Only ${product.stock} unit(s) of ${product.name} are available.`],
        },
      });
    }

    db.prepare(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, product_id) DO UPDATE SET
         quantity = excluded.quantity,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).run(userId, product.id, qty);
  });

  return getCart(userId, req);
}

function removeItem(userId, productId, req = null) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError("Invalid product.", 400, { fieldErrors: { product_id: ["Enter a valid product ID."] } });
  }
  getDb().prepare("DELETE FROM cart_items WHERE user_id = ? AND product_id = ?").run(userId, id);
  return getCart(userId, req);
}

function clearCart(userId) {
  getDb().prepare("DELETE FROM cart_items WHERE user_id = ?").run(userId);
}

function syncCart(userId, items = [], req = null) {
  transaction((db) => {
    const merged = new Map();
    for (const entry of items) {
      const pid = Number(entry && (entry.product_id ?? entry.productId));
      const qty = Number(entry && entry.quantity);
      if (!Number.isInteger(pid) || pid < 1 || !Number.isInteger(qty) || qty < 1) continue;
      merged.set(pid, (merged.get(pid) || 0) + qty);
    }

    const upsert = db.prepare(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, product_id) DO UPDATE SET
         quantity = MIN(MAX(cart_items.quantity, excluded.quantity), ?),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    );

    for (const [productId, requestedQty] of merged.entries()) {
      const product = db
        .prepare("SELECT id, stock FROM products WHERE id = ? AND is_active = 1")
        .get(productId);
      if (!product || product.stock < 1) continue;
      const clamped = Math.min(requestedQty, product.stock);
      upsert.run(userId, product.id, clamped, product.stock);
    }
  });

  return getCart(userId, req);
}

module.exports = {
  getCart,
  addItem,
  setItemQuantity,
  removeItem,
  clearCart,
  syncCart,
  SHIPPING_FREE_THRESHOLD,
  SHIPPING_FEE,
};
