const asyncHandler = require("../utils/asyncHandler");
const ordersService = require("./orders.service");

const create = asyncHandler(async (req, res) => {
  const { created, order } = ordersService.createOrder(req.user.id, req.body, req);
  res.status(created ? 201 : 200).json(order);
});

const list = asyncHandler(async (req, res) => {
  const orders = ordersService.listUserOrders(req.user.id, req);
  res.json(orders);
});

const getById = asyncHandler(async (req, res) => {
  const order = ordersService.getUserOrderById(req.user.id, req.params.id, req);
  res.json(order);
});

module.exports = { create, list, getById };
