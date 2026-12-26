const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const pool = require("../../../shared/db/db");

const customerAuth = async (req, res, next) => {
  try {
    const authorization = req.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }

    let decoded;
    try {
      decoded = jwt.verify(authorization.slice(7), process.env.JWT_SECRET);
    } catch (error) {
      return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }

    if (!decoded.userId) {
      return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }
    if (String(decoded.userType).toUpperCase() !== "CUSTOMER") {
      return res.status(401).json({ success: false, message: "Customer authentication required" });
    }

    const tokenHash = crypto.createHash("sha256").update(authorization.slice(7)).digest("hex");
    const revoked = await pool.query(
      "SELECT 1 FROM revoked_auth_sessions WHERE token_hash = $1 AND expires_at > NOW()",
      [tokenHash]
    );
    if (revoked.rowCount > 0) {
      return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }

    const result = await pool.query(
      `SELECT u.id, to_jsonb(u)->>'customer_session_version' AS session_version FROM users u
       JOIN customer_profiles cp ON cp.user_id = u.id
       WHERE u.id = $1 AND u.user_type = 'CUSTOMER'
         AND u.account_status = 'ACTIVE' AND u.deleted_at IS NULL`,
      [decoded.userId]
    );
    if (result.rowCount === 0) {
      return res.status(403).json({ success: false, message: "An active customer account is required" });
    }

    if (result.rows[0].session_version && result.rows[0].session_version !== decoded.sessionVersion) {
      return res.status(401).json({ success: false, message: 'Sign in again.' });
    }
    req.customerSession = { id: result.rows[0].id, tokenHash,
      version: result.rows[0].session_version ?? null, expires: decoded.exp * 1000 };
    req.user = { id: result.rows[0].id, userId: result.rows[0].id };
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = customerAuth;
