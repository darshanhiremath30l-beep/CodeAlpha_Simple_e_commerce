const asyncHandler = require("../utils/asyncHandler");
const adminService = require("./admin.service");

const stats = asyncHandler(async (_req, res) => {
  res.json(adminService.getDashboardStats());
});

const createCategory = asyncHandler(async (req, res) => {
  const category = adminService.createCategory(req.body, req.file, req);
  res.status(201).json(category);
});

const updateCategory = asyncHandler(async (req, res) => {
  const category = adminService.updateCategory(req.params.id, req.body, req.file, req);
  res.json(category);
});

const deleteCategory = asyncHandler(async (req, res) => {
  adminService.deleteCategory(req.params.id);
  res.status(204).send();
});

const listProducts = asyncHandler(async (req, res) => {
  res.json(adminService.listProducts(req.query, req));
});

const createProduct = asyncHandler(async (req, res) => {
  const product = adminService.createProduct(req.body, req.file, req);
  res.status(201).json(product);
});

const updateProduct = asyncHandler(async (req, res) => {
  const product = adminService.updateProduct(req.params.id, req.body, req.file, req);
  res.json(product);
});

const deleteProduct = asyncHandler(async (req, res) => {
  const result = adminService.deleteProduct(req.params.id);
  res.json(result);
});

const listOrders = asyncHandler(async (req, res) => {
  res.json(adminService.listAllOrders(req.query, req));
});

const updateOrderStatus = asyncHandler(async (req, res) => {
  const order = adminService.updateOrderStatus(req.params.id, req.body.status, req);
  res.json(order);
});

const listUsers = asyncHandler(async (_req, res) => {
  res.json(adminService.listUsers());
});

module.exports = {
  stats,
  createCategory,
  updateCategory,
  deleteCategory,
  listProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  listOrders,
  updateOrderStatus,
  listUsers,
};
