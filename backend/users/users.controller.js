const asyncHandler = require("../utils/asyncHandler");
const usersService = require("./users.service");

const register = asyncHandler(async (req, res) => {
  const result = usersService.register(req.body);
  res.status(201).json(result);
});

const login = asyncHandler(async (req, res) => {
  const result = usersService.login(req.body);
  res.status(200).json(result);
});

const logout = asyncHandler(async (req, res) => {
  usersService.logout(req.user.id);
  res.status(204).send();
});

const currentUser = asyncHandler(async (req, res) => {
  const user = usersService.getCurrentUser(req.user.id);
  res.status(200).json(user);
});

const passwordReset = asyncHandler(async (_req, res) => {
  res.status(501).json({
    detail: "Password reset via email is not enabled yet. Please contact support.",
  });
});

module.exports = { register, login, logout, currentUser, passwordReset };
