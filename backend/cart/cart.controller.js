const asyncHandler = require("../utils/asyncHandler");
const cartService = require("./cart.service");

const getCart = asyncHandler(async (req, res) => {
  const cart = cartService.getCart(req.user.id, req);
  res.json(cart);
});

const addItem = asyncHandler(async (req, res) => {
  const { product_id, quantity = 1 } = req.body;
  const cart = cartService.addItem(req.user.id, product_id, Number(quantity), req);
  res.status(200).json(cart);
});

const syncCart = asyncHandler(async (req, res) => {
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  const cart = cartService.syncCart(req.user.id, items, req);
  res.status(200).json(cart);
});

const updateItem = asyncHandler(async (req, res) => {
  const cart = cartService.setItemQuantity(req.user.id, req.params.productId, Number(req.body.quantity), req);
  res.status(200).json(cart);
});

const removeItem = asyncHandler(async (req, res) => {
  const cart = cartService.removeItem(req.user.id, req.params.productId, req);
  res.status(200).json(cart);
});

const clearCart = asyncHandler(async (req, res) => {
  cartService.clearCart(req.user.id);
  res.status(204).send();
});

module.exports = { getCart, addItem, syncCart, updateItem, removeItem, clearCart };
