const express = require("express");
const { body, param } = require("express-validator");
const validateRequest = require("../middleware/validate");
const { authenticate } = require("../middleware/auth");
const controller = require("./cart.controller");

const router = express.Router();

router.use(authenticate);

router.get("/", controller.getCart);

router.post(
  "/",
  [
    body("product_id").isInt({ min: 1 }).withMessage("product_id must be a positive integer."),
    body("quantity").optional().isInt({ min: 1 }).withMessage("quantity must be a positive integer."),
  ],
  validateRequest,
  controller.addItem
);

router.put(
  "/sync",
  [body("items").isArray().withMessage("items must be an array.")],
  validateRequest,
  controller.syncCart
);

router.patch(
  "/:productId",
  [
    param("productId").isInt({ min: 1 }).withMessage("Invalid product ID."),
    body("quantity").isInt({ min: 0 }).withMessage("quantity must be an integer >= 0."),
  ],
  validateRequest,
  controller.updateItem
);

router.delete(
  "/:productId",
  [param("productId").isInt({ min: 1 }).withMessage("Invalid product ID.")],
  validateRequest,
  controller.removeItem
);

router.delete("/", controller.clearCart);

module.exports = router;
