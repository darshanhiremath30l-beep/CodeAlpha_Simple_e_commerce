/**
 * Application error formatted to integrate with NovaCartApi error parsing.
 */
class AppError extends Error {
  constructor(message, status = 400, { fieldErrors = null, detail = null, nonFieldErrors = null } = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.detail = detail;
    this.nonFieldErrors = nonFieldErrors;
  }
}

module.exports = AppError;
