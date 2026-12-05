const { getDb, transaction } = require("../config/db");
const { resolveMediaUrl } = require("../middleware/upload");
const { SHIPPING_FREE_THRESHOLD, SHIPPING_FEE } = require("../cart/cart.service");
const AppError = require("../utils/AppError");

function formatOrder(orderRow, itemRows = [], req = null) {
  return {
    id: orderRow.id,
    order_number: orderRow.order_number,
    status: orderRow.status,
    created_at: orderRow.created_at,
    payment_method: orderRow.payment_method,
    customer: {
      full_name: orderRow.customer_full_name,
      email: orderRow.customer_email,
      phone: orderRow.customer_phone,
    },
    shipping_address: {
      address_line1: orderRow.shipping_address_line1,
      address_line2: orderRow.shipping_address_line2 || "",
      city: orderRow.shipping_city,
      state: orderRow.shipping_state,
      postal_code: orderRow.shipping_postal_code,
      country: orderRow.shipping_country,
    },
    notes: orderRow.notes || "",
    items: itemRows.map((item) => ({
      product_id: item.product_id,
      product_name: item.product_name,
      image: resolveMediaUrl(req, item.image_url),
      quantity: Number(item.quantity),
      unit_price: Number(item.unit_price),
      line_total: Number(item.line_total),
    })),
    subtotal: Number(orderRow.subtotal),
    shipping: Number(orderRow.shipping),
    total: Number(orderRow.total),
  };
}

function fetchOrderWithItems(db, orderId, req = null) {
  const orderRow = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!orderRow) return null;
  const itemRows = db
    .prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC")
    .all(orderId);
  return formatOrder(orderRow, itemRows, req);
}

function createOrder(userId, payload, req = null) {
  const clientReference = String(payload.client_reference || "").trim();
  if (!clientReference) {
    throw new AppError("Missing client reference.", 400, {
      fieldErrors: { client_reference: ["client_reference is required."] },
    });
  }

  return transaction((db) => {
    const existing = db
      .prepare("SELECT id FROM orders WHERE user_id = ? AND client_reference = ?")
      .get(userId, clientReference);
    if (existing) {
      return { created: false, order: fetchOrderWithItems(db, existing.id, req) };
    }

    let rawItems = Array.isArray(payload.items) && payload.items.length ? payload.items : null;
    if (!rawItems) {
      rawItems = db
        .prepare("SELECT product_id, quantity FROM cart_items WHERE user_id = ?")
        .all(userId);
    }

    if (!rawItems || !rawItems.length) {
      throw new AppError("Your cart is empty.", 400, {
        nonFieldErrors: ["Add at least one item to place an order."],
      });
    }

    // Merge duplicate product IDs in request
    const requestedMap = new Map();
    for (const entry of rawItems) {
      const pid = Number(entry && (entry.product_id ?? entry.productId));
      const qty = Number(entry && entry.quantity);
      if (!Number.isInteger(pid) || pid < 1 || !Number.isInteger(qty) || qty < 1) {
        throw new AppError("Invalid order item.", 400, {
          nonFieldErrors: ["Each order item must have a valid product_id and positive quantity."],
        });
      }
      requestedMap.set(pid, (requestedMap.get(pid) || 0) + qty);
    }

    const selectProduct = db.prepare(
      "SELECT id, name, price, stock, image_url, is_active FROM products WHERE id = ? AND is_active = 1"
    );
    const deductStock = db.prepare(
      "UPDATE products SET stock = stock - ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND stock >= ?"
    );

    const resolvedItems = [];
    for (const [productId, quantity] of requestedMap.entries()) {
      const product = selectProduct.get(productId);
      if (!product) {
        throw new AppError("One or more products in your cart are no longer available.", 400, {
          nonFieldErrors: [`Product #${productId} is no longer available.`],
        });
      }
      if (product.stock < quantity) {
        throw new AppError(`Insufficient stock for ${product.name}.`, 400, {
          nonFieldErrors: [
            product.stock > 0
              ? `Only ${product.stock} unit(s) of ${product.name} remain in stock.`
              : `${product.name} is currently out of stock.`,
          ],
        });
      }
      const unitPrice = Number(product.price);
      resolvedItems.push({
        productId: product.id,
        name: product.name,
        imageUrl: product.image_url,
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
      });
    }

    const subtotal = resolvedItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const shipping = subtotal >= SHIPPING_FREE_THRESHOLD ? 0 : SHIPPING_FEE;
    const total = subtotal + shipping;

    const { customer, shipping_address: addr } = payload;
    const insertResult = db
      .prepare(
        `INSERT INTO orders (
           client_reference, user_id, status, payment_method,
           customer_full_name, customer_email, customer_phone,
           shipping_address_line1, shipping_address_line2,
           shipping_city, shipping_state, shipping_postal_code, shipping_country,
           notes, subtotal, shipping, total
         ) VALUES (?, ?, 'pending', 'cod', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        clientReference,
        userId,
        customer.full_name.trim(),
        customer.email.trim().toLowerCase(),
        customer.phone.trim(),
        addr.address_line1.trim(),
        (addr.address_line2 || "").trim(),
        addr.city.trim(),
        addr.state.trim(),
        addr.postal_code.trim(),
        (addr.country || "IN").trim().toUpperCase(),
        (payload.notes || "").trim(),
        subtotal,
        shipping,
        total
      );

    const orderId = Number(insertResult.lastInsertRowid);
    const orderNumber = `NC-${String(orderId).padStart(6, "0")}`;
    db.prepare("UPDATE orders SET order_number = ? WHERE id = ?").run(orderNumber, orderId);

    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, image_url, quantity, unit_price, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    for (const item of resolvedItems) {
      const updated = deductStock.run(item.quantity, item.productId, item.quantity);
      if (updated.changes !== 1) {
        throw new AppError(`Insufficient stock for ${item.name}.`, 400);
      }
      insertItem.run(
        orderId,
        item.productId,
        item.name,
        item.imageUrl,
        item.quantity,
        item.unitPrice,
        item.lineTotal
      );
    }

    db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(userId);

    return { created: true, order: fetchOrderWithItems(db, orderId, req) };
  });
}

function listUserOrders(userId, req = null) {
  const db = getDb();
  const orderRows = db
    .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC")
    .all(userId);

  if (!orderRows.length) return [];

  const itemStmt = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC");
  return orderRows.map((row) => formatOrder(row, itemStmt.all(row.id), req));
}

function getUserOrderById(userId, orderId, req = null) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id < 1) {
    throw new AppError("Not found.", 404, { detail: "Not found." });
  }
  const db = getDb();
  const orderRow = db.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").get(id, userId);
  if (!orderRow) {
    throw new AppError("Not found.", 404, { detail: "Not found." });
  }
  const items = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC").all(id);
  return formatOrder(orderRow, items, req);
}

module.exports = { createOrder, listUserOrders, getUserOrderById, formatOrder };
