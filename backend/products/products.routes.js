const express = require("express");
const { query } = require("express-validator");
const validateRequest = require("../middleware/validate");
const controller = require("./products.controller");

const router = express.Router();

const listRules = [
  query("min_price").optional({ values: "falsy" }).isFloat({ min: 0 }).withMessage("min_price must be a non-negative number."),
  query("max_price").optional({ values: "falsy" }).isFloat({ min: 0 }).withMessage("max_price must be a non-negative number."),
  query("page").optional({ values: "falsy" }).isInt({ min: 1 }).withMessage("page must be a positive integer."),
  query("limit").optional({ values: "falsy" }).isInt({ min: 1, max: 100 }).withMessage("limit must be between 1 and 100."),
];

router.get("/", listRules, validateRequest, controller.list);
router.get("/:id", controller.getById);

module.exports = router;
