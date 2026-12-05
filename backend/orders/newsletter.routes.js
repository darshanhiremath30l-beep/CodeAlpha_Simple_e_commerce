const express = require("express");
const { body } = require("express-validator");
const { getDb } = require("../config/db");
const validateRequest = require("../middleware/validate");
const asyncHandler = require("../utils/asyncHandler");

const router = express.Router();

router.post(
  "/",
  [
    body("email")
      .trim()
      .notEmpty()
      .withMessage("Email is required.")
      .isEmail()
      .withMessage("Please enter a valid email address."),
  ],
  validateRequest,
  asyncHandler(async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    getDb()
      .prepare("INSERT INTO newsletter_subscribers (email) VALUES (?) ON CONFLICT(email) DO NOTHING")
      .run(email);
    res.status(201).json({ email, subscribed: true });
  })
);

module.exports = router;
