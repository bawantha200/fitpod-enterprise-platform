const jwt = require('jsonwebtoken');

const requireCustomerAuth = (req, res, next) => {
  const authorization = req.headers.authorization;
  if (!authorization || !authorization.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required.' });
  }

  try {
    const decoded = jwt.verify(authorization.slice(7), process.env.JWT_SECRET);
    if (!decoded.userId || String(decoded.userType).toUpperCase() !== 'CUSTOMER') {
      return res.status(401).json({ success: false, message: 'Customer authentication required.' });
    }
    req.user = { id: decoded.userId, email: decoded.email, userType: decoded.userType };
    return next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
};

module.exports = requireCustomerAuth;
