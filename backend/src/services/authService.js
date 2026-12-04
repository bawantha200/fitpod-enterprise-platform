
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const pool = require("../config/db");
const {
  verifyGoogleIdToken,
  verifyFacebookAccessToken,
} = require("./socialIdentityVerifier");

const createSocialAuthError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const verifySocialIdentity = async (provider, credentials) => {
  if (provider === "GOOGLE") {
    return verifyGoogleIdToken(credentials?.idToken);
  }
  if (provider === "FACEBOOK") {
    return verifyFacebookAccessToken(credentials?.accessToken);
  }
  throw createSocialAuthError("Unsupported authentication provider.", 400, "UNSUPPORTED_PROVIDER");
};

const issueCustomerSession = (user, profile) => {
  // Keep the CUSTOMER JWT claims and expiry identical to the existing login flow.
  const token = jwt.sign(
    {
      userId: user.id,
      email: user.email,
      userType: user.user_type,
      role: null,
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

const findMappedCustomer = async (client, provider, providerUserId, lock = false) => {
  const result = await client.query(
    `SELECT u.id, u.name, u.email, u.user_type, u.account_status, u.deleted_at,
            cp.id AS profile_id, cp.phone, cp.height, cp.weight
     FROM user_auth_providers p
     JOIN users u ON u.id = p.user_id
     LEFT JOIN customer_profiles cp ON cp.user_id = u.id
     WHERE p.provider = $1 AND p.provider_user_id = $2
     ${lock ? "FOR UPDATE OF u" : ""}`,
    [provider, providerUserId]
  );
  return result.rows[0] || null;
};

const socialLogin = async (provider, credentials) => {
  const identity = await verifySocialIdentity(provider, credentials);
  const email = identity.email.trim().toLowerCase();
  const name = identity.name.trim();
  if (!email || !name || !identity.providerUserId) {
    throw createSocialAuthError("The provider did not return the profile information required for FitPod.", 422, "PROVIDER_PROFILE_INCOMPLETE");
  }

  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Serialize both provider identity and email resolution. Sorting lock keys
    // gives concurrent sign-ins a consistent lock order and avoids deadlocks.
    const lockKeys = [
      `email:${email}`,
      `provider:${provider}:${identity.providerUserId}`,
    ].sort();
    for (const lockKey of lockKeys) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
    }

    let user = await findMappedCustomer(client, provider, identity.providerUserId, true);
    let profile;

    if (user) {
      if (user.deleted_at || user.account_status !== "ACTIVE") {
        throw createSocialAuthError("This FitPod account is inactive. Please contact support.", 403, "ACCOUNT_INACTIVE");
      }
      if (user.user_type !== "CUSTOMER" || !user.profile_id) {
        throw createSocialAuthError("This provider is not linked to an eligible customer account.", 403, "CUSTOMER_ACCOUNT_REQUIRED");
      }
      profile = {
        id: user.profile_id,
        phone: user.phone,
        height: user.height,
        weight: user.weight,
      };
    } else {
      const existingEmail = await client.query(
        `SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1`,
        [email]
      );
      if (existingEmail.rows.length) {
        throw createSocialAuthError(
          "An account already uses this email. Automatic linking is disabled; sign in with the existing method or contact support.",
          409,
          "ACCOUNT_LINKING_REQUIRED"
        );
      }

      const randomPassword = crypto.randomBytes(48).toString("base64url");
      const passwordHash = await bcrypt.hash(randomPassword, 10);
      const userResult = await client.query(
        `INSERT INTO users (name, email, password_hash, user_type, account_status)
         VALUES ($1, $2, $3, 'CUSTOMER', 'ACTIVE')
         RETURNING id, name, email, user_type, account_status, deleted_at`,
        [name, email, passwordHash]
      );
      user = userResult.rows[0];

      const profileResult = await client.query(
        `INSERT INTO customer_profiles (user_id)
         VALUES ($1)
         RETURNING id, phone, height, weight`,
        [user.id]
      );
      profile = profileResult.rows[0];

      await client.query(
        `INSERT INTO user_auth_providers (user_id, provider, provider_user_id)
         VALUES ($1, $2, $3)`,
        [user.id, provider, identity.providerUserId]
      );
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return issueCustomerSession(user, profile);
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    if (error.code === "23505") {
      if (error.constraint === "users_email_key") {
        throw createSocialAuthError(
          "An account already uses this email. Automatic linking is disabled; sign in with the existing method or contact support.",
          409,
          "ACCOUNT_LINKING_REQUIRED"
        );
      }
      throw createSocialAuthError("This provider account is already linked. Please try signing in again.", 409, "PROVIDER_IDENTITY_CONFLICT");
    }
    throw error;
  } finally {
    client.release();
  }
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

    // Create CUSTOMER user
    const userResult = await client.query(
      `INSERT INTO users 
       (name, email, password_hash, user_type, account_status)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, user_type`,
      [
        name.trim(),
        normalizedEmail,
        passwordHash,
        "CUSTOMER",
        "ACTIVE",
      ]
    );

    const user = userResult.rows[0];

    // Create customer profile
    await client.query(
      `INSERT INTO customer_profiles (user_id, phone)
       VALUES ($1, $2)`,
      [user.id, phone || null]
    );

    // Create the customer's wallet atomically with the account.
    await client.query(
      `INSERT INTO wallets (customer_id, balance)
       SELECT id, 0
         FROM customer_profiles
        WHERE user_id = $1
       ON CONFLICT (customer_id) DO NOTHING`,
      [user.id]
    );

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

    if (error.code === "23505") {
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
const login = async ({ email, password }) => {
  if (!email || !password) {
    const error = new Error("Email and password are required");
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Find user
  const userResult = await pool.query(
    `SELECT id, name, email, password_hash, user_type, account_status
     FROM users
     WHERE LOWER(email) = LOWER($1)
     AND deleted_at IS NULL`,
    [normalizedEmail]
  );

  if (userResult.rows.length === 0) {
    const error = new Error("Invalid email or password");
    error.statusCode = 401;
    throw error;
  }

  const user = userResult.rows[0];

  // Account status check
  if (user.account_status !== "ACTIVE") {
    const error = new Error(
      "Your account is not active. Please contact support."
    );
    error.statusCode = 403;
    throw error;
  }

  // Password check
  const isPasswordValid = await bcrypt.compare(
    password,
    user.password_hash
  );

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

    profile = profileResult.rows[0] || null;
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

  let decoded;

  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    const error = new Error("Invalid or expired token");
    error.statusCode = 401;
    throw error;
  }

  const userResult = await pool.query(
    `SELECT id, name, email, user_type, account_status
     FROM users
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
  delete safeUser.account_status;
  return safeUser;
};

// ==========================================
// EXPORT
// ==========================================
module.exports = { register, login, getMe, socialLogin };
