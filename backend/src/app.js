const { METHODS } = require("node:http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit"); 
const pool = require("./config/db");

const { createAuthRouter } = require("./routes/authRoutes");
const { createDirectSocialComposition } = require("./services/directSocialComposition");
const walletRoutes = require("./routes/walletRoutes");
const bookingRoutes = require("./routes/bookingRoutes");
const friendRoutes = require("./routes/friendRoutes");
const groupBookingRoutes = require("./routes/groupBookingRoutes");
const podRoutes = require("./routes/podRoutes");
const { handleDirectSocialBodyError } = require("./controllers/directSocialController");
const publicWebsiteContentRoutes = require("./routes/publicWebsiteContentRoutes").router;
const bannerRoutes = require("./routes/bannerRoutes");

const notFoundMiddleware = require("./middleware/notFoundMiddleware");
const errorMiddleware = require("./middleware/errorMiddleware");

const app = express();


app.use(helmet()); 

const corsOptions = {
  origin: "http://localhost:8081",
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

const directSocialPath = /^\/api\/auth\/(?:google(?:\/nonce|\/link)?|facebook(?:\/link)?)\/?$/i;
const directSocialLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  skip: req => req.method !== "POST",
  message: { success: false, message: "Too many social sign-in attempts. Please try again after a minute." },
});
const parseSocialJson = express.json({ limit: "40kb", inflate: false });
app.use(directSocialPath, (req, res, next) => {
  if (req.method === "POST") res.set("Cache-Control", "no-store");
  next();
}, directSocialLimiter, (req, res, next) => {
  if (req.method !== "POST") return next();
  if (req.is(["*/*"]) && !req.is("application/json")) {
    return handleDirectSocialBodyError({ status: 415 }, req, res, next);
  }
  return parseSocialJson(req, res, next);
}, handleDirectSocialBodyError);

// Parse CMS requests with a smaller limit before the global JSON parser.
app.use("/api/admin/website-contents", express.json({ limit: "256kb" }));
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));


app.use((req, res, next) => {
  const startedAt = performance.now();
  const method = METHODS.includes(req.method) ? req.method : "UNKNOWN";

  res.once("finish", () => {
    // Express stores the registered route template here, without request values.
    const route = typeof req.route?.path === "string" ? req.route.path : null;
    console.info("HTTP request", {
      method,
      route,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    });
  });

  if (/^\/api\/(admin\/)?website-contents(?:\/|$)/.test(req.path)) {
    console.log("CMS request body omitted");
  } else if (req.method === "POST" && /^\/api\/auth\/(google|facebook)$/.test(req.path)) {
    console.log("Request Body: [social authentication credentials redacted]");
  } else {
    console.log('Request Body:', req.body);
  }
  next();
});


const generalLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, 
  max: 100, 
  message: { success: false, message: "Too many requests from this IP, please try again later." }
});
app.use("/api", generalLimiter);

const authLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, 
  max: 5, 
  message: { success: false, message: "Too many login attempts. Please try again after a minute." }
});

// ==========================================
// 3. Routes
// ==========================================

// Welcome route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "FitPod Backend API is running",
  });
});

// Database health check
app.get("/api/health", async (req, res, next) => {
  try {
    const result = await pool.query(
      "SELECT NOW() AS server_time, current_database() AS database_name"
    );

    res.json({
      success: true,
      message: "Database connected successfully",
      data: result.rows[0],
    });
  } catch (error) {
    next(error);
  }
});

// API Routes
app.use("/api/wallet", walletRoutes);
app.use("/api/bookings", bookingRoutes);
app.use("/api/friends", friendRoutes);

app.use("/api/group-bookings", groupBookingRoutes);
app.use("/api/pods", podRoutes);
app.use("/api/auth", authLimiter, createAuthRouter(createDirectSocialComposition(pool)));
app.use("/api/website-contents", publicWebsiteContentRoutes);

app.use("/api/banners", bannerRoutes);
// ==========================================
// 4. Error Handling
// ==========================================

app.use(notFoundMiddleware);
app.use(errorMiddleware);

module.exports = app;
