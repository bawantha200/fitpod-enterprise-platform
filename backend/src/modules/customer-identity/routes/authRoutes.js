
const express = require("express");

const validateRequest = require("../../../shared/http/validateRequest");
const { loginValidator } = require("../../../shared/validation/commonValidators");

const authController = require("../controllers/authController");
const customerAuth = require("../middleware/customerAuth");
const { createDirectSocialHandler, createGoogleNonceHandler } = require("../controllers/directSocialController");

function createAuthRouter(directSocial = {}) {
  const router = express.Router();
  router.post("/register", authController.register);

  router.post("/login", loginValidator, validateRequest, authController.login);

  router.post("/google/nonce", createGoogleNonceHandler(directSocial));
  router.post("/google", createDirectSocialHandler("GOOGLE", directSocial));
  router.post("/facebook", createDirectSocialHandler("FACEBOOK", directSocial));
  for (const provider of ["google", "facebook"]) {
    const link = createDirectSocialHandler(provider.toUpperCase(), directSocial, true);
    router.post(`/${provider}/link`, (req, res, next) => {
      if (!directSocial.isEnabled?.()) return link(req, res);
      return customerAuth(req, res, next);
    }, link);
  }
  router.post("/logout", authController.logout);
  router.get("/me", authController.getMe);
  return router;
}

module.exports = createAuthRouter();
module.exports.createAuthRouter = createAuthRouter;
