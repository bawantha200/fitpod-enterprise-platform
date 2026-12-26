const express = require("express");
const { param, query } = require("express-validator");
const customerAuth = require("../middleware/customerAuth");
const validateRequest = require("../../../shared/http/validateRequest");
const controller = require("../controllers/friendController");

const router = express.Router();
const uuid = name => param(name).isUUID().withMessage(`${name} must be a valid UUID`);
const validate = rules => [...rules, validateRequest];

router.use(customerAuth);
router.get("/search", require("express-rate-limit")({ windowMs: 60000, limit: 12, keyGenerator: req => req.user.id }),
  validate([query("query").isString().trim().isLength({ min: 3, max: 80 })]), controller.search);
router.post("/request/:receiverUserId", validate([uuid("receiverUserId")]), controller.send);
router.get("/received", controller.received);
router.get("/sent", controller.sent);
router.get("/", controller.friends);
router.put("/:requestId/accept", validate([uuid("requestId")]), controller.accept);
router.put("/:requestId/reject", validate([uuid("requestId")]), controller.reject);
router.delete("/:requestId/cancel", validate([uuid("requestId")]), controller.cancel);
router.delete("/:requestId/remove", validate([uuid("requestId")]), controller.remove);

module.exports = router;
