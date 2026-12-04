
const express = require("express");
const router = express.Router();

const validateRequest = require("../middleware/validateRequest");
const { loginValidator } = require("../validators/commonValidators");

const authController = require("../controllers/authController");

router.post("/register", authController.register);

router.post(
  "/login",
  loginValidator,
  validateRequest,
  authController.login
);

router.post("/google", authController.googleLogin);
router.post("/facebook", authController.facebookLogin);

router.get("/me", authController.getMe);

module.exports = router;
