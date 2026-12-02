
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");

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
    `SELECT id, name, email, user_type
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

  return userResult.rows[0];
};

// ==========================================
// EXPORT
// ==========================================
module.exports = { register, login, getMe };
