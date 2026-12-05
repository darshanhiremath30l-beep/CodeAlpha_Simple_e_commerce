const { validationResult } = require("express-validator");
const AppError = require("../utils/AppError");

function assignNestedError(target, pathKey, message) {
  const parts = String(pathKey).split(".");
  if (parts.length === 1) {
    if (!Array.isArray(target[pathKey])) target[pathKey] = [];
    if (!target[pathKey].includes(message)) target[pathKey].push(message);
    return;
  }

  let cursor = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    if (!cursor[part] || typeof cursor[part] !== "object" || Array.isArray(cursor[part])) {
      cursor[part] = {};
    }
    cursor = cursor[part];
  }

  const leaf = parts[parts.length - 1];
  if (!Array.isArray(cursor[leaf])) cursor[leaf] = [];
  if (!cursor[leaf].includes(message)) cursor[leaf].push(message);
}

/**
 * Express middleware that formats express-validator failures into DRF-compatible field error payloads.
 */
function validateRequest(req, _res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const fieldErrors = {};
  for (const err of result.array({ onlyFirstError: true })) {
    const key = err.path || err.param || "non_field_errors";
    assignNestedError(fieldErrors, key, String(err.msg));
  }

  return next(new AppError("Validation failed.", 400, { fieldErrors }));
}

module.exports = validateRequest;
