const express = require("express");
const cafeController = require("../controllers/cafeController");
const validateRequest = require("../middleware/validateRequest");
const requireAdminAuth = require('../middleware/requireAdminAuth');
const validators = require("../validators/cafeValidators");

const router = express.Router();

// Guest-readable menu endpoints.
router.get("/menu", cafeController.getPublicMenu);
router.get("/categories", cafeController.getCategories);

// All Admin endpoints use the shared Admin role guard. Public reads above stay public.
router.use('/admin', requireAdminAuth);

// Admin-only category management.
router.get("/admin/categories", cafeController.getAdminCategories);
router.post("/admin/categories", validators.createCategoryValidator, validateRequest, cafeController.createCategory);
router.patch("/admin/categories/:categoryId", validators.updateCategoryValidator, validateRequest, cafeController.updateCategory);
router.patch("/admin/categories/:categoryId/active", validators.categoryActiveValidator, validateRequest, cafeController.updateCategory);
router.delete("/admin/categories/:categoryId", validators.validateCategoryId, validateRequest, cafeController.deleteCategory);

// Admin-only menu item management.
router.get("/admin/items", cafeController.getAdminItems);
router.get("/admin/items/:itemId", validators.validateItemId, validateRequest, cafeController.getAdminItem);
router.post("/admin/items", validators.createItemValidator, validateRequest, cafeController.createItem);
router.patch("/admin/items/:itemId", validators.updateItemValidator, validateRequest, cafeController.updateItem);
router.patch("/admin/items/:itemId/availability", validators.availabilityValidator, validateRequest, cafeController.updateAvailability);
router.delete("/admin/items/:itemId", validators.validateItemId, validateRequest, cafeController.deleteItem);

module.exports = router;
