const express = require("express");
const cafeController = require("../controllers/cafeController");
const validateRequest = require("../middleware/validateRequest");
const validators = require("../validators/cafeValidators");

const router = express.Router();

// Integration point: the authentication teammate must supply the real
// authentication + café Admin role middleware. Until it is wired here,
// every Admin-only route fails closed and cannot read or mutate data.
const cafeAdminAuthorizationPending = (req, res) => res.status(503).json({
  success: false,
  message: "Café administration is unavailable until the shared authentication and authorization middleware is integrated.",
  code: "CAFE_AUTH_INTEGRATION_PENDING",
});

// Guest-readable menu endpoints.
router.get("/menu", cafeController.getPublicMenu);
router.get("/categories", cafeController.getCategories);

// Admin-only category management. Validation runs before the fail-closed
// authorization integration point; valid requests cannot reach controllers.
router.get("/admin/categories", cafeAdminAuthorizationPending, cafeController.getAdminCategories);
router.post("/admin/categories", validators.createCategoryValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.createCategory);
router.patch("/admin/categories/:categoryId", validators.updateCategoryValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.updateCategory);
router.patch("/admin/categories/:categoryId/active", validators.categoryActiveValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.updateCategory);
router.delete("/admin/categories/:categoryId", validators.validateCategoryId, validateRequest, cafeAdminAuthorizationPending, cafeController.deleteCategory);

// Admin-only menu item management.
router.get("/admin/items", cafeAdminAuthorizationPending, cafeController.getAdminItems);
router.get("/admin/items/:itemId", validators.validateItemId, validateRequest, cafeAdminAuthorizationPending, cafeController.getAdminItem);
router.post("/admin/items", validators.createItemValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.createItem);
router.patch("/admin/items/:itemId", validators.updateItemValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.updateItem);
router.patch("/admin/items/:itemId/availability", validators.availabilityValidator, validateRequest, cafeAdminAuthorizationPending, cafeController.updateAvailability);
router.delete("/admin/items/:itemId", validators.validateItemId, validateRequest, cafeAdminAuthorizationPending, cafeController.deleteItem);

module.exports = router;
