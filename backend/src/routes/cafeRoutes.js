const express = require("express");
const cafeController = require("../controllers/cafeController");
const validateRequest = require("../middleware/validateRequest");
const requireAdminAuth = require('../middleware/requireAdminAuth');
const requireCustomerAuth = require('../middleware/requireCustomerAuth');
const requireCafeStaffAuth = require('../middleware/requireCafeStaffAuth');
const validators = require("../validators/cafeValidators");
const orderValidators = require('../validators/cafeOrderValidators');
const cafeOrderController = require('../controllers/cafeOrderController');
const cafeReportController = require('../controllers/cafeReportController');
const reportValidators = require('../validators/cafeReportValidators');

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

// Customer order routes use the shared Customer authentication contract.
router.post('/orders', requireCustomerAuth, orderValidators.customerOrderValidators, validateRequest, cafeOrderController.createCustomerOrder);
router.get('/orders/my', requireCustomerAuth, cafeOrderController.listCustomerOrders);
router.get('/orders/:orderId', requireCustomerAuth, orderValidators.orderIdValidator, validateRequest, cafeOrderController.getCustomerOrder);

// Café Staff routes use the shared Café Staff role middleware.
router.use('/staff', requireCafeStaffAuth);
router.get('/staff/orders', orderValidators.staffListValidators, validateRequest, cafeOrderController.listStaffOrders);
router.get('/staff/orders/:orderId', orderValidators.orderIdValidator, validateRequest, cafeOrderController.getStaffOrder);
router.post('/staff/orders/walk-in', orderValidators.walkInOrderValidators, validateRequest, cafeOrderController.createWalkInOrder);
router.patch('/staff/orders/:orderId/status', orderValidators.updateStatusValidators, validateRequest, cafeOrderController.updateStaffStatus);

router.get('/admin/orders', orderValidators.adminListValidators, validateRequest, cafeOrderController.listAdminOrders);
router.get('/admin/orders/:orderId', orderValidators.orderIdValidator, validateRequest, cafeOrderController.getAdminOrder);
router.get('/admin/reports', reportValidators.reportValidators, validateRequest, cafeReportController.getAdminReport);

module.exports = router;
