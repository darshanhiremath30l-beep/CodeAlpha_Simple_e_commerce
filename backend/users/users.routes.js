const express = require("express");
const { body } = require("express-validator");
const rateLimit = require("express-rate-limit");
const validateRequest = require("../middleware/validate");
const { authenticate } = require("../middleware/auth");
const controller = require("./users.controller");

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { detail: "Too many authentication attempts. Please try again later." },
});

const validatePhone = (value) => {
  if (!value) return true;
  const trimmed = String(value).trim();
  if (!trimmed) return true;
  const digits = trimmed.replace(/\D/g, "");
  if (!/^\+?[\d\s()-]+$/.test(trimmed) || digits.length < 10 || digits.length > 15) {
    throw new Error("Enter a valid phone number (10–15 digits).");
  }
  return true;
};

const registerRules = [
  body("full_name")
    .trim()
    .notEmpty()
    .withMessage("Full name is required.")
    .isLength({ min: 2, max: 100 })
    .withMessage("Full name must be between 2 and 100 characters."),
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required.")
    .isEmail()
    .withMessage("Enter a valid email address."),
  body("phone").optional({ values: "falsy" }).custom(validatePhone),
  body("password")
    .isString()
    .withMessage("Password is required.")
    .notEmpty()
    .withMessage("Password is required.")
    .isLength({ min: 8, max: 128 })
    .withMessage("Password must be between 8 and 128 characters."),
  body("password_confirm")
    .isString()
    .withMessage("Please confirm your password.")
    .notEmpty()
    .withMessage("Please confirm your password.")
    .custom((value, { req }) => {
      if (value !== req.body.password) {
        throw new Error("Passwords do not match.");
      }
      return true;
    }),
];

const loginRules = [
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required.")
    .isEmail()
    .withMessage("Enter a valid email address."),
  body("password").isString().notEmpty().withMessage("Password is required."),
];

const passwordResetRules = [
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required.")
    .isEmail()
    .withMessage("Enter a valid email address."),
];

router.post("/register", authLimiter, registerRules, validateRequest, controller.register);
router.post("/login", authLimiter, loginRules, validateRequest, controller.login);
router.post("/logout", authenticate, controller.logout);
router.get("/user", authenticate, controller.currentUser);
router.post("/password/reset", authLimiter, passwordResetRules, validateRequest, controller.passwordReset);

module.exports = router;
