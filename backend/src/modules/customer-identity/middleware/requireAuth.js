const authService = require('../services/authService');

module.exports = async (req, res, next) => {
  try {
    const user = await authService.getMe(req.headers.authorization);
    req.user = { ...user, userId: user.id };
    return next();
  } catch (error) {
    return res.status(error.statusCode || 401).json({
      success: false,
      message: error.message || 'Authentication required',
    });
  }
};
