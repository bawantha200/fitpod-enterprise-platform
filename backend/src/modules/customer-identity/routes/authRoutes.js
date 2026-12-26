
const express = require("express");

const validateRequest = require("../../../shared/http/validateRequest");
const { loginValidator } = require("../../../shared/validation/commonValidators");

const authController = require("../controllers/authController");
const customerAuth = require("../middleware/customerAuth");
const { createDirectSocialHandler, createGoogleNonceHandler } = require("../controllers/directSocialController");

function requireWebOrigin(req, res, next) {
  const origin = req.get("Origin");
  const host = req.get("Host");
  const localHttp = !req.secure && host === "localhost:5173";
  if (!req.is("application/json") || !host || (!req.secure && !localHttp) ||
      origin !== `${req.protocol}://${host}` ||
      (req.get("Sec-Fetch-Site") && req.get("Sec-Fetch-Site") !== "same-origin")) {
    return res.set("Cache-Control", "no-store").status(403).json({
      success: false, message: "Google sign-in requires the FitPod web origin.", data: { code: "GOOGLE_WEB_ORIGIN_REQUIRED" },
    });
  }
  next();
}

function createAuthRouter(directSocial = {}) {
  const router = express.Router();
  require('./passwordRecovery')(router);
  router.post("/register", authController.register);

  // The integrated test mailbox may use a plus alias. Keep the exact address
  // after validation so a reset test never attempts login against its parent.
  router.post("/login", (req, res, next) => {
    const email = req.body?.email;
    if (typeof email === 'string' && req.app?.locals?.customerAuthOnly &&
        email.trim().toLowerCase() === req.app.locals.recoveryTestMailbox) {
      res.locals.recoveryLogin = email.trim().toLowerCase();
    }
    next();
  }, loginValidator, validateRequest, (req, res, next) => {
    if (res.locals.recoveryLogin) req.body.email = res.locals.recoveryLogin;
    return authController.login(req, res, next);
  });

  router.post("/google/nonce", createGoogleNonceHandler(directSocial));
  router.post("/google", createDirectSocialHandler("GOOGLE", directSocial));
  router.post("/google/web/nonce", requireWebOrigin, createGoogleNonceHandler(directSocial.googleWeb));
  router.post("/google/web", requireWebOrigin, createDirectSocialHandler("GOOGLE", directSocial.googleWeb));
  const webLink = createDirectSocialHandler("GOOGLE", directSocial.googleWeb, true);
  router.post("/google/web/link", requireWebOrigin, (req, res, next) => {
    if (!directSocial.googleWeb?.isEnabled?.()) return webLink(req, res);
    return customerAuth(req, res, next);
  }, webLink);
  const link = createDirectSocialHandler("GOOGLE", directSocial, true);
  router.post("/google/link", (req, res, next) => {
    if (!directSocial.isEnabled?.()) return link(req, res);
    return customerAuth(req, res, next);
  }, link);
  router.post("/logout", authController.logout);
  router.get("/me", authController.getMe);
  router.use('/profile', require('./profileRoutes'));
  return router;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
