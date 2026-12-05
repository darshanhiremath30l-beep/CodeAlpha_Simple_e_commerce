const express = require("express");
const { body } = require("express-validator");
const validateRequest = require("../middleware/validate");
const { authenticate } = require("../middleware/auth");
const controller = require("./orders.controller");

const router = express.Router();

router.use(authenticate);

const validatePhone = (value) => {
  const trimmed = String(value || "").trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!/^\+?[\d\s()-]+$/.test(trimmed) || digits.length < 10 || digits.length > 15) {
    throw new Error("Enter a valid phone number (10–15 digits).");
  }
  return true;
};

const createOrderRules = [
  body("client_reference")
    .trim()
    .notEmpty()
    .withMessage("Order reference is required.")
    .isLength({ max: 120 }),
  body("customer.full_name")
    .trim()
    .notEmpty()
    .withMessage("Full name is required.")
    .isLength({ min: 2, max: 100 })
    .withMessage("Full name must be between 2 and 100 characters."),
  body("customer.email")
    .trim()
    .notEmpty()
    .withMessage("Email is required.")
    .isEmail()
    .withMessage("Enter a valid email address."),
  body("customer.phone")
    .trim()
    .notEmpty()
    .withMessage("Phone number is required.")
    .custom(validatePhone),
  body("shipping_address.address_line1")
    .trim()
    .notEmpty()
    .withMessage("Address is required.")
    .isLength({ min: 5, max: 200 })
    .withMessage("Enter your full street address."),
  body("shipping_address.address_line2")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 200 })
    .withMessage("Address line 2 must be at most 200 characters."),
  body("shipping_address.city")
    .trim()
    .notEmpty()
    .withMessage("City is required.")
    .isLength({ max: 80 }),
  body("shipping_address.state")
    .trim()
    .notEmpty()
    .withMessage("State is required.")
    .isLength({ max: 80 }),
  body("shipping_address.postal_code")
    .trim()
    .notEmpty()
    .withMessage("PIN code is required.")
    .matches(/^[1-9]\d{5}$/)
    .withMessage("Enter a valid 6-digit PIN code."),
  body("payment_method")
    .trim()
    .equals("cod")
    .withMessage("Only Cash on Delivery is currently supported."),
  body("notes")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 500 })
    .withMessage("Notes must be at most 500 characters."),
  body("items")
    .optional()
    .isArray({ min: 1 })
    .withMessage("Order must contain at least one item."),
];

router.post("/", createOrderRules, validateRequest, controller.create);
router.get("/", controller.list);
router.get("/:id", controller.getById);

module.exports = router;
