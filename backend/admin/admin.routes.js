const express = require("express");
const { body, param } = require("express-validator");
const validateRequest = require("../middleware/validate");
const { authenticate, requireAdmin } = require("../middleware/auth");
const { uploadProductImage, uploadCategoryImage } = require("../middleware/upload");
const controller = require("./admin.controller");

const router = express.Router();

router.use(authenticate, requireAdmin);

router.get("/stats", controller.stats);

/* ---------- Categories ---------- */
router.post(
  "/categories",
  uploadCategoryImage,
  [
    body("name").trim().notEmpty().withMessage("Category name is required.").isLength({ max: 100 }),
    body("slug").optional({ values: "falsy" }).trim().isLength({ max: 100 }),
    body("description").optional({ values: "falsy" }).trim().isLength({ max: 500 }),
  ],
  validateRequest,
  controller.createCategory
);

router.patch(
  "/categories/:id",
  uploadCategoryImage,
  [
    param("id").isInt({ min: 1 }).withMessage("Invalid category ID."),
    body("name").optional().trim().notEmpty().withMessage("Category name cannot be empty.").isLength({ max: 100 }),
    body("slug").optional().trim().notEmpty().withMessage("Slug cannot be empty.").isLength({ max: 100 }),
    body("description").optional().trim().isLength({ max: 500 }),
  ],
  validateRequest,
  controller.updateCategory
);

router.delete(
  "/categories/:id",
  [param("id").isInt({ min: 1 }).withMessage("Invalid category ID.")],
  validateRequest,
  controller.deleteCategory
);

/* ---------- Products ---------- */
router.get("/products", controller.listProducts);

router.post(
  "/products",
  uploadProductImage,
  [
    body("name").trim().notEmpty().withMessage("Product name is required.").isLength({ max: 180 }),
    body("price").isFloat({ min: 0 }).withMessage("Price must be a non-negative number."),
    body("original_price")
      .optional({ values: "falsy" })
      .isFloat({ min: 0 })
      .withMessage("Original price must be a non-negative number."),
    body("stock").optional().isInt({ min: 0 }).withMessage("Stock must be a non-negative integer."),
    body("description").optional({ values: "falsy" }).trim().isLength({ max: 2000 }),
    body("badge").optional({ values: "falsy" }).trim().isLength({ max: 40 }),
  ],
  validateRequest,
  controller.createProduct
);

router.patch(
  "/products/:id",
  uploadProductImage,
  [
    param("id").isInt({ min: 1 }).withMessage("Invalid product ID."),
    body("name").optional().trim().notEmpty().withMessage("Product name cannot be empty.").isLength({ max: 180 }),
    body("price").optional().isFloat({ min: 0 }).withMessage("Price must be a non-negative number."),
    body("original_price")
      .optional({ values: "falsy" })
      .isFloat({ min: 0 })
      .withMessage("Original price must be a non-negative number."),
    body("stock").optional().isInt({ min: 0 }).withMessage("Stock must be a non-negative integer."),
    body("description").optional().trim().isLength({ max: 2000 }),
    body("badge").optional({ values: "falsy" }).trim().isLength({ max: 40 }),
  ],
  validateRequest,
  controller.updateProduct
);

router.delete(
  "/products/:id",
  [param("id").isInt({ min: 1 }).withMessage("Invalid product ID.")],
  validateRequest,
  controller.deleteProduct
);

/* ---------- Orders ---------- */
router.get("/orders", controller.listOrders);

router.patch(
  "/orders/:id/status",
  [
    param("id").isInt({ min: 1 }).withMessage("Invalid order ID."),
    body("status")
      .trim()
      .isIn(["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"])
      .withMessage("Status must be one of: pending, confirmed, processing, shipped, delivered, cancelled."),
  ],
  validateRequest,
  controller.updateOrderStatus
);

/* ---------- Users ---------- */
router.get("/users", controller.listUsers);

module.exports = router;
