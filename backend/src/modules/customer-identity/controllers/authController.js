
const authService = require("../services/authService");
const { apiResponse } = require("../../../shared/http/apiResponse");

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
    res.status(error.statusCode || 500);
    console.error("Authentication request failed", { operation: "register", status: res.statusCode });

    return res.json(
      apiResponse(
        false,
        res.statusCode < 500 ? error.message : "Registration failed",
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
      customerOnly: res.locals?.customerAuthOnly === true || req.app?.locals.customerAuthOnly === true,
    });

    return res.status(200).json(
      apiResponse(
        true,
        "Login successful",
        result
      )
    );

  } catch (error) {
    res.status(error.statusCode || 500);
    res.authFailureCode = error.code;
    console.error("Authentication request failed", { operation: "login", status: res.statusCode });

    return res.json(
      apiResponse(
        false,
        (res.statusCode < 500 && error.message) || "Login failed",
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
    if (res.locals?.customerAuthOnly && user.user_type !== 'CUSTOMER') {
      return res.status(403).json(apiResponse(false, 'Customer authentication required', null));
    }

    return res.status(200).json(
      apiResponse(
        true,
        "User fetched successfully",
        user
      )
    );

  } catch (error) {
    res.status(error.statusCode || 500);
    res.authFailureCode = error.code;
    console.error("Authentication request failed", { operation: "get_current_user", status: res.statusCode });

    return res.json(
      apiResponse(
        false,
        (res.statusCode < 500 && error.message) || "Failed to fetch user",
        null
      )
    );
  }
};

const logout = async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    await authService.revokeSession(req.headers.authorization);
    return res.status(200).json(apiResponse(true, "Logout successful", null));
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return res.status(statusCode).json(
      apiResponse(
        false,
        statusCode < 500 ? error.message : "Logout could not be completed. Please try again.",
        null
      )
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
  logout,
};
