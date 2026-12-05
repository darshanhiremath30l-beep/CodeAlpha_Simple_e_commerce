const asyncHandler = require("../utils/asyncHandler");
const categoriesService = require("./categories.service");

const list = asyncHandler(async (req, res) => {
  const categories = categoriesService.listCategories(req);
  res.json(categories);
});

const getBySlug = asyncHandler(async (req, res) => {
  const category = categoriesService.getCategoryBySlug(req.params.slug, req);
  res.json(category);
});

module.exports = { list, getBySlug };
