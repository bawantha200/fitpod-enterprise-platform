const jwt = require("jsonwebtoken");
const { randomUUID } = require("node:crypto");

function issueCustomerSession(user, profile, {
  signingKey = process.env.JWT_SECRET,
  expiresIn = process.env.JWT_EXPIRES_IN || "7d",
  issuer,
  audience,
} = {}) {
  const token = jwt.sign(
    { userId: user.id, email: user.email, userType: user.user_type, role: null,
      ...(user.session_version && { sessionVersion: user.session_version }) },
    signingKey,
    { expiresIn, jwtid: randomUUID(), ...(issuer && { issuer }), ...(audience && { audience }) }
  );
  return {
    token,
    user: { id: user.id, name: user.name, email: user.email, userType: user.user_type, profile,
      ...(user.email_verification_status && {
        pendingContactEmail: user.pending_contact_email ?? null,
        emailVerificationStatus: user.email_verification_status,
      }),
    },
  };
}

module.exports = { issueCustomerSession };
