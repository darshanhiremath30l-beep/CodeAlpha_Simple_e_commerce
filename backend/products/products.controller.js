const asyncHandler = require("../utils/asyncHandler");
const productsService = require("./products.service");

const list = asyncHandler(async (req, res) => {
  const result = productsService.listProducts(req.query, req);
  res.json(result);
});

const getById = asyncHandler(async (req, res) => {
  const product = productsService.getProductById(req.params.id, req);
  res.json(product);
});

module.exports = { list, getById };
