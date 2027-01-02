const { METHODS } = require("node:http");
const { isIP } = require("node:net");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit"); 
const pool = require("./shared/db/db");
const { getPublisherPool } = require("./shared/db/bookingPools");
const { createCorsOptions } = require('./config/corsOptions');
const { createStaffAuthorizationConfig } = require('./modules/staff/index');
const { createAdminPersistentSessions, adminSessionCors } = require('./modules/staff/index');
const { mountSharedStaffPortal } = require('./config/sharedStaffPortal');

const { createAuthRouter } = require("./modules/customer-identity/index");
const { createStaffAuthRouter } = require("./modules/staff/index");
const { createAdminBookingRouter } = require('./modules/booking-reporting/index');
const { requireAdminAuth } = require('./modules/staff/index');
const { requireAdminSession } = require('./modules/staff/middleware/requireAdminAuth');
const { createAdminMonitoringRouter } = require('./modules/staff/routes/adminMonitoringRoutes');
const { mountAdministratorAccounts } = require('./modules/staff/routes/administratorAccountsRoutes');
const { createDirectSocialComposition } = require("./modules/customer-identity/index");
const { createWalletRouter, getOwnWalletBalance } = require("./modules/payments/index");
const { processVerifiedBookingNotification } = require("./modules/booking");
const { bookingRouter: bookingRoutes, createAdminBookingPricingRouter, createAdminBookingRulesRouter, createAdminPodRouter, createPodBookingConfigurationRouter } = require("./modules/booking/index");
const { cafeRouter: cafeRoutes } = require("./modules/cafe/index");
const cafeOrderOperations = {
  controller: require("./modules/cafe/controllers/cafeOrderController"),
  validators: require("./modules/cafe/validators/cafeOrderValidators"),
  validateRequest: require("./shared/http/validateRequest"),
  reports: {
    controller: require("./modules/cafe/controllers/cafeStaffReportController"),
    validators: require("./modules/cafe/validators/cafeStaffReportValidators"),
    validateRequest: require("./shared/http/validateRequest"),
  },
};
const { friendRouter: friendRoutes } = require("./modules/customer-identity/index");
const { groupBookingRouter: groupBookingRoutes } = require("./modules/booking/index");
const { podRouter: podRoutes } = require("./modules/booking/index");
const { handleDirectSocialBodyError } = require("./modules/customer-identity/index");
const { saveLiveInventory } = require('./modules/inventory/repositories/saveLiveInventory');
const { liveInventory } = require('./modules/inventory/repositories/liveInventory');
const {
  createAdminWebsiteContentRouter,
  publicWebsiteContentRouter: publicWebsiteContentRoutes,
  bannerRouter: bannerRoutes,
} = require("./modules/website-content/index");
const { createChatbotModule } = require("./modules/chatbot");
const { readChatbotInferenceConfig } = require("./modules/chatbot/config/chatbotInferenceConfig");
const websiteContentRepository = require("./modules/website-content/repositories/websiteContentRepository");

const notFoundMiddleware = require("./shared/http/notFoundMiddleware");
const errorMiddleware = require("./shared/http/errorMiddleware");

const app = express();

try {
  app.locals.staffAuthorization = createStaffAuthorizationConfig(pool);
} catch {
  console.warn("Staff authorization unavailable: invalid STAFF_JWT_SIGNING_KEY configuration.");
}
app.locals.adminPersistentSessions = createAdminPersistentSessions(pool, app.locals.staffAuthorization);

const normalizeProxyIp = ip => ip.replace(/^::ffff:(?=\d+\.)/i, "");
const trustedHttpsProxies = new Set((process.env.FITPOD_TRUSTED_HTTPS_PROXY_IPS || "")
  .split(",").map(ip => normalizeProxyIp(ip.trim())).filter(ip => isIP(ip)));
if (trustedHttpsProxies.size) {
  app.set("trust proxy", (ip, hop) => hop === 0 && trustedHttpsProxies.has(normalizeProxyIp(ip)));
}

app.use(helmet()); 

const corsOptions = adminSessionCors(app.locals.adminPersistentSessions, createCorsOptions());

app.use(cors(corsOptions));
app.options(/.*/, cors(corsOptions));

const directSocial = createDirectSocialComposition(pool);

const directSocialPath = /^\/api\/auth\/google(?:\/nonce|\/link|\/web(?:\/nonce|\/link)?)?\/?$/i;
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

const { requestLine } = require("./shared/http/developmentRequestLog");

function logRequest(req, res, next) {
  const startedAt = performance.now();
  const method = METHODS.includes(req.method) ? req.method : "UNKNOWN";

  res.once("finish", () => {
    if (process.argv.includes("--local-development")) {
      console.info(requestLine(req, res, performance.now() - startedAt));
      return;
    }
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
  } else if (req.method === "POST" &&
      (directSocialPath.test(req.path) || /^\/api\/auth\/(?:login|register)\/?$/i.test(req.path))) {
    console.log("Authentication request body omitted");
  }
  next();
}

const generalLimiter = rateLimit({
  windowMs: 60_000,
  max: 100,
  message: { success: false, message: "Too many requests from this IP, please try again later." }
});

// Staff login has a dedicated limiter and parser. Protected staff routes use the general limiter.
app.use("/api", createStaffAuthRouter(logRequest, generalLimiter, app.locals.adminPersistentSessions));
app.use('/api/admin/users', logRequest, generalLimiter,
  require('./modules/staff/routes/customerManagementRoutes').createCustomerManagementRoutes(pool));
try {
  app.locals.sharedStaffPortalMounted = mountSharedStaffPortal(app, process.env, undefined, {
    cafeOrderOperations,
    saveInventory: (action, body, staff) => saveLiveInventory(pool, action, body, staff),
    readInventory: (page, permissions, offset) => liveInventory(pool, page, permissions, offset),
  }) === true;
} catch {
  app.locals.sharedStaffPortalMounted = false;
  console.warn('Shared Staff APIs remain disabled because their configuration is invalid.');
}

// Apply the booking settings payload limit before the global parser.
app.use('/api/admin/booking-rules', logRequest, generalLimiter,
  createAdminBookingRulesRouter({ requireAdminAuth, pool, publisher: getPublisherPool() }));

// Parse CMS requests with a smaller limit before the global JSON parser.
app.use("/api/admin/website-contents", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  return next();
});
app.use("/api/admin/website-contents", express.json({ limit: "256kb" }));
// Keep the chatbot's bounded body parser ahead of the global 10 MiB parser.
const chatbotModule = createChatbotModule({ db: pool, websiteContentRepository,
  walletBalanceService: { getOwnWalletBalance }, ...readChatbotInferenceConfig(), requireAdmin: requireAdminAuth });
app.use("/api/chatbot", chatbotModule.router);
app.use('/api/admin/chatbot', chatbotModule.adminRouter);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(logRequest);

app.use("/api", generalLimiter);

const authLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, 
  max: 5, 
  skip: req => /^\/profile(?:\/|$)/i.test(req.path),
  message: { success: false, message: "Too many login attempts. Please try again after a minute." }
});
const simpleLanSessionLimiter = rateLimit({
  windowMs: 60_000,
  max: 5,
  message: { success: false, message: 'Too many session checks. Please try again after a minute.' },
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
const { createAdminWalletRouter } = require('./modules/payments/routes/adminWalletRoutes');
app.use('/api/admin/monitoring', createAdminMonitoringRouter(pool));
app.use('/api/admin/wallets', createAdminWalletRouter(pool));
const { createAdminPaymentRouter } = require('./modules/payments/routes/adminPaymentRoutes');
app.use('/api/admin/payments', createAdminPaymentRouter(pool));
const adminWriterPool = process.env.NODE_ENV !== 'test' && process.env.FITPOD_ADMIN_SETUP_DATABASE_URL
  ? require('./shared/db/adminWriterPool').createAdminWriterPool()
  : null;
const adminPasswordWriterPool = process.env.FITPOD_ADMIN_PASSWORD_DATABASE_URL
  ? require('./shared/db/adminWriterPool').createLocalAdminPasswordWriterPool()
  : null;
if (adminWriterPool || adminPasswordWriterPool) app.locals.closeAdminWriterPool = () =>
  Promise.all([adminWriterPool?.end(), adminPasswordWriterPool?.end()]);
mountAdministratorAccounts(app, pool, adminWriterPool && {
  pool: adminWriterPool, origin: process.env.ADMIN_SESSION_ORIGIN, lifecycle: true, approvals: true,
}, adminPasswordWriterPool && {
  pool: adminPasswordWriterPool, origin: process.env.ADMIN_SESSION_ORIGIN,
});
app.use('/api/admin/bookings', createAdminBookingRouter({ requireAdminAuth }));
app.use('/api/admin/booking-pricing', createAdminBookingPricingRouter({ verifiedAdminMiddleware: requireAdminAuth }));
app.use('/api/admin/pods', createAdminPodRouter({ verifiedAdminMiddleware: requireAdminSession }));
app.use('/api/admin/pod-booking-configurations', createPodBookingConfigurationRouter({ verifiedAdminMiddleware: requireAdminAuth }));
app.use('/api/admin/website-contents', createAdminWebsiteContentRouter({ requireAdmin: requireAdminAuth }));
app.use("/api/wallet", createWalletRouter({ processBookingNotification: processVerifiedBookingNotification }));
app.use("/api/bookings", bookingRoutes);
app.use("/api/cafe", cafeRoutes);
app.use("/api/friends", friendRoutes);

app.use("/api/group-bookings", groupBookingRoutes);
app.use("/api/pods", podRoutes);
app.use('/api/auth', (req, res, next) => {
  const sessionCheck = res.locals.simpleLan && req.method === 'GET' && /^\/me\/?$/i.test(req.path);
  return (sessionCheck ? simpleLanSessionLimiter : authLimiter)(req, res, next);
}, createAuthRouter(directSocial));
app.use("/api/website-contents", publicWebsiteContentRoutes);

app.use("/api/banners", bannerRoutes);
// ==========================================
// 4. Error Handling
// ==========================================

app.use(notFoundMiddleware);
app.use(errorMiddleware);

module.exports = app;
