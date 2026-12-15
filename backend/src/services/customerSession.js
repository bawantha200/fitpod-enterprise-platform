const jwt = require("jsonwebtoken");

function issueCustomerSession(user, profile, {
  signingKey = process.env.JWT_SECRET,
  expiresIn = process.env.JWT_EXPIRES_IN || "7d",
  issuer,
  audience,
} = {}) {
  const token = jwt.sign(
    { userId: user.id, email: user.email, userType: user.user_type, role: null },
    signingKey,
    { expiresIn, ...(issuer && { issuer }), ...(audience && { audience }) }
  );
  return {
    token,
    user: { id: user.id, name: user.name, email: user.email, userType: user.user_type, profile },
  };
}

module.exports = { issueCustomerSession };
