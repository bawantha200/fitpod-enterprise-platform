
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
  router.post("/register", authController.register);

  router.post("/login", loginValidator, validateRequest, authController.login);

  router.post("/google/nonce", createGoogleNonceHandler(directSocial));
  router.post("/google", createDirectSocialHandler("GOOGLE", directSocial));
  router.post("/google/web/nonce", requireWebOrigin, createGoogleNonceHandler(directSocial.googleWeb));
  router.post("/google/web", requireWebOrigin, createDirectSocialHandler("GOOGLE", directSocial.googleWeb));
  const link = createDirectSocialHandler("GOOGLE", directSocial, true);
  router.post("/google/link", (req, res, next) => {
    if (!directSocial.isEnabled?.()) return link(req, res);
    return customerAuth(req, res, next);
  }, link);
  router.post("/logout", authController.logout);
  router.get("/me", authController.getMe);
  return router;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
