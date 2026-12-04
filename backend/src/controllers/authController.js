
const authService = require("../services/authService");
const { apiResponse } = require("../utils/apiResponse");

// ==========================================
// REGISTER CUSTOMER
// ==========================================
const register = async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body;

    // Call registration service
    const result = await authService.register({
      name,
      email,
      password,
      phone,
    });

    return res.status(201).json(
      apiResponse(
        true,
        "Registration successful",
        result
      )
    );

  } catch (error) {
    console.error("REGISTER ERROR:", error);

    return res.status(error.statusCode || 500).json(
      apiResponse(
        false,
        error.message || "Registration failed",
        null
      )
    );
  }
};

// ==========================================
// LOGIN USER
// ==========================================
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Call login service
    const result = await authService.login({
      email,
      password,
    });

    return res.status(200).json(
      apiResponse(
        true,
        "Login successful",
        result
      )
    );

  } catch (error) {
    console.error("LOGIN ERROR:", error);

    return res.status(error.statusCode || 500).json(
      apiResponse(
        false,
        error.message || "Login failed",
        null
      )
    );
  }
};

// ==========================================
// GET CURRENT LOGGED-IN USER
// ==========================================
const getMe = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // Call get current user service
    const user = await authService.getMe(authHeader);

    return res.status(200).json(
      apiResponse(
        true,
        "User fetched successfully",
        user
      )
    );

  } catch (error) {
    console.error("GET CURRENT USER ERROR:", error);

    return res.status(error.statusCode || 500).json(
      apiResponse(
        false,
        error.message || "Failed to fetch user",
        null
      )
    );
  }
};

const socialLogin = provider => async (req, res) => {
  try {
    const result = await authService.socialLogin(provider, req.body || {});
    return res.status(200).json(
      apiResponse(true, `${provider} authentication successful`, result)
    );
  } catch (error) {
    // Provider tokens and secrets are intentionally never logged.
    const statusCode = error.statusCode || 500;
    const data = error.code ? { code: error.code } : null;
    return res.status(statusCode).json(
      apiResponse(false, error.message || "Social authentication failed", data)
    );
  }
};

// ==========================================
// EXPORT CONTROLLER FUNCTIONS
// ==========================================
module.exports = {
  register,
  login,
  getMe,
  googleLogin: socialLogin("GOOGLE"),
  facebookLogin: socialLogin("FACEBOOK"),
};
