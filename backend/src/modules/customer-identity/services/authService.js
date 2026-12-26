
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const pool = require("../../../shared/db/db");
const { provisionCustomer } = require("./customerProvisioning");

const BCRYPT_HASH = /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/;
// Public timing fixture, never stored on accounts or accepted as a credential.
const DUMMY_HASH = "$2b$10$STsWcB9fxGMPy5TbZ9xg8OYPUI4MI7daYIHWY3NHnapPDZ/yUALoy";
const hasPassword = hash => typeof hash === "string" && BCRYPT_HASH.test(hash);

const getBearerToken = authHeader => {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    const error = new Error("No token provided");
    error.statusCode = 401;
    throw error;
  }
  return authHeader.slice(7);
};

const isSessionRevoked = async token => {
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const result = await pool.query(
    "SELECT 1 FROM revoked_auth_sessions WHERE token_hash = $1 AND expires_at > NOW()",
    [tokenHash]
  );
  return result.rowCount > 0;
};

const revokeSession = async (authHeader, executor = pool) => {
  const token = getBearerToken(authHeader);
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }
  if (!Number.isInteger(decoded.exp)) {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  await executor.query(
    `INSERT INTO revoked_auth_sessions (token_hash, expires_at)
     VALUES ($1, to_timestamp($2)) ON CONFLICT (token_hash) DO NOTHING`,
    [tokenHash, decoded.exp]
  );
};

// ==========================================
// REGISTER
// ==========================================
const register = async ({ name, email, password, phone }) => {
  let client;

  try {
    // Validate required fields
    if (!name || !email || !password) {
      const error = new Error("Name, email and password are required");
      error.statusCode = 400;
      throw error;
    }

    if (password.length < 8) {
      const error = new Error("Password must be at least 8 characters long");
      error.statusCode = 400;
      throw error;
    }

    const normalizedEmail = email.trim().toLowerCase();

    client = await pool.connect();

    await client.query("BEGIN");

    // Check existing user
    const existingUser = await client.query(
      `SELECT id FROM users
       WHERE LOWER(email) = LOWER($1)
       AND deleted_at IS NULL`,
      [normalizedEmail]
    );

    if (existingUser.rows.length > 0) {
      const error = new Error("Email address already registered");
      error.statusCode = 409;
      throw error;
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    const { user } = await provisionCustomer(client, {
      name: name.trim(), email: normalizedEmail, passwordHash, phone,
    });

    // Create JWT
    const token = jwt.sign(
      {
        userId: user.id,
        email: user.email,
        userType: user.user_type,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
    );

    await client.query("COMMIT");

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        userType: user.user_type,
      },
    };
  } catch (error) {
    if (client) {
      await client.query("ROLLBACK");
    }

    if (error.code === "23505" &&
        ["users_email_key", "users_fitpod_canonical_email_unique"].includes(error.constraint)) {
      error.statusCode = 409;
      error.message = "Email address already registered";
    }

    throw error;
  } finally {
    if (client) {
      client.release();
    }
  }
};

// ==========================================
// LOGIN
// ==========================================
const login = async ({ email, password, customerOnly = false }) => {
  if (typeof email !== "string" || !email || typeof password !== "string" || !password) {
    const error = new Error("Email and password are required");
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Find user
  const userResult = await pool.query(
    `SELECT id, name, email, password_hash, user_type, account_status,
       to_jsonb(u)->>'customer_session_version' AS session_version,
       to_jsonb(u)->>'customer_password_confirmed' AS password_confirmed
     FROM users u
     WHERE LOWER(email) = LOWER($1)
     AND deleted_at IS NULL${customerOnly ? " AND user_type = 'CUSTOMER'" : ""}`,
    [normalizedEmail]
  );

  const [user] = userResult.rows;
  const hash = user?.password_hash;
  if (!hasPassword(hash)) {
    // Keep missing accounts and accounts without a usable password on the same path.
    await bcrypt.compare(password, DUMMY_HASH);
    const error = new Error("Invalid email or password");
    error.statusCode = 401;
    throw error;
  }

  // Account status check
  if (user.account_status !== "ACTIVE") {
    const error = new Error(
      "Your account is not active. Please contact support."
    );
    error.statusCode = 403;
    throw error;
  }

  // Password check
  const isPasswordValid = await bcrypt.compare(password, hash);

  if (!isPasswordValid) {
    const error = new Error("Invalid email or password");
    error.statusCode = 401;
    throw error;
  }

  // Fetch profile
  let profile = null;

  if (user.user_type === "CUSTOMER") {
    const profileResult = await pool.query(
      `SELECT id, phone, height, weight
       FROM customer_profiles
       WHERE user_id = $1`,
      [user.id]
    );

    if (profileResult.rows.length !== 1) {
      const error = new Error("Your customer profile is unavailable. Please contact support.");
      error.statusCode = 409;
      throw error;
    }
    profile = profileResult.rows[0];
    // An older Google-only registration could have a random bcrypt placeholder.
    // A successful password comparison proves a customer knows this credential.
    if (user.password_confirmed === 'false') {
      await pool.query(`UPDATE public.users SET customer_password_confirmed=true
        WHERE id=$1 AND password_hash=$2 AND user_type='CUSTOMER' AND customer_password_confirmed=false`,
        [user.id, hash]);
    }
  } else if (user.user_type === "STAFF") {
    const profileResult = await pool.query(
      `SELECT sp.id, sp.employee_code, r.name AS role
       FROM staff_profiles sp
       JOIN roles r ON r.id = sp.role_id
       WHERE sp.user_id = $1`,
      [user.id]
    );

    profile = profileResult.rows[0] || null;
  }

  // Create JWT
  const token = jwt.sign(
    {
      userId: user.id,
      email: user.email,
      userType: user.user_type,
      role: profile?.role || null,
      ...(user.user_type === 'CUSTOMER' && user.session_version && { sessionVersion: user.session_version }),
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );

  return {
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      userType: user.user_type,
      profile,
    },
  };
};

// ==========================================
// GET CURRENT USER
// ==========================================
const getMe = async (authHeader) => {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    const error = new Error("No token provided");
    error.statusCode = 401;
    throw error;
  }

  const token = authHeader.split(" ")[1];

  if (await isSessionRevoked(token)) {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }

  if (await isSessionRevoked(token)) {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }

  const userResult = await pool.query(
    `SELECT id, name, email, user_type, account_status,
       to_jsonb(u)->>'customer_session_version' AS session_version,
       to_jsonb(u)->>'pending_contact_email' AS "pendingContactEmail",
       to_jsonb(u)->>'email_verification_status' AS "emailVerificationStatus"
     FROM users u
     WHERE id = $1
     AND deleted_at IS NULL`,
    [decoded.userId]
  );

  if (userResult.rows.length === 0) {
    const error = new Error("User not found");
    error.statusCode = 404;
    throw error;
  }

  const user = userResult.rows[0];
  if (user.account_status !== "ACTIVE") {
    const error = new Error("Your account is not active. Please contact support.");
    error.statusCode = 403;
    throw error;
  }

  const safeUser = { ...user };
  if (user.user_type === 'CUSTOMER' && user.session_version && decoded.sessionVersion !== user.session_version) {
    throw Object.assign(new Error('Sign in again.'), { statusCode: 401 });
  }
  delete safeUser.session_version;
  delete safeUser.account_status;
  return safeUser;
};

// ==========================================
// EXPORT
// ==========================================
module.exports = {
  register,
  login,
  getMe,
  revokeSession,
  hasPassword,
};
