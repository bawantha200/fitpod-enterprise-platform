const { requireAdminPermission } = require('../../staff/middleware/requireAdminAuth');
const express = require("express");
const cafeController = require("../controllers/cafeController");
const cafeOrderController = require("../controllers/cafeOrderController");
const cafeReportController = require("../controllers/cafeReportController");
const cafePromotionController = require("../controllers/cafePromotionController");
const validateRequest = require("../../../shared/http/validateRequest");
const { requireAdminAuth } = require("../../staff");
const { requireCustomerAuth } = require("../../customer-identity");
const validators = require("../validators/cafeValidators");
const orderValidators = require("../validators/cafeOrderValidators");
const reportValidators = require("../validators/cafeReportValidators");
const promotionValidators = require("../validators/cafePromotionValidators");

const { requireFinancialAvailability, financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');
const { holdPayhereNotification } = require('../../payments/services/holdPayhereNotification');
const router = express.Router();

// Guest-readable menu endpoints remain public.
router.get("/menu", cafeController.getPublicMenu);
router.get("/categories", cafeController.getCategories);

// Public customer menu reads above are registered before Admin protection.
router.use("/admin", requireAdminAuth);

router.get("/admin/categories", requireAdminPermission('admin.cafe_categories.read'), cafeController.getAdminCategories);
router.post("/admin/categories", requireAdminPermission('admin.cafe_categories.create'), validators.createCategoryValidator, validateRequest, cafeController.createCategory);
router.patch("/admin/categories/:categoryId", requireAdminPermission('admin.cafe_categories.update'), validators.updateCategoryValidator, validateRequest, cafeController.updateCategory);
router.patch("/admin/categories/:categoryId/active", requireAdminPermission('admin.cafe_categories.set_active'), validators.categoryActiveValidator, validateRequest, cafeController.updateCategory);
router.delete("/admin/categories/:categoryId", requireAdminPermission('admin.cafe_categories.remove'), validators.validateCategoryId, validateRequest, cafeController.deleteCategory);

router.get("/admin/items", requireAdminPermission('admin.cafe_menu.read'), cafeController.getAdminItems);
router.get("/admin/items/:itemId", requireAdminPermission('admin.cafe_menu.read'), validators.validateItemId, validateRequest, cafeController.getAdminItem);
router.post("/admin/items", requireAdminPermission('admin.cafe_menu.create'), validators.createItemValidator, validateRequest, cafeController.createItem);
router.patch("/admin/items/:itemId", requireAdminPermission('admin.cafe_menu.update'), validators.updateItemValidator, validateRequest, cafeController.updateItem);
router.patch("/admin/items/:itemId/availability", requireAdminPermission('admin.cafe_menu.set_availability'), validators.availabilityValidator, validateRequest, cafeController.updateAvailability);
router.delete("/admin/items/:itemId", requireAdminPermission('admin.cafe_menu.remove'), validators.validateItemId, validateRequest, cafeController.deleteItem);

router.get("/admin/promotions", requireAdminPermission('admin.promotions.read'), cafePromotionController.list);
router.get("/admin/promotions/:promotionId", requireAdminPermission('admin.promotions.read'), promotionValidators.promotionIdValidator, validateRequest, cafePromotionController.get);
router.post("/admin/promotions", requireAdminPermission('admin.promotions.update'), promotionValidators.promotionBodyValidators, validateRequest, cafePromotionController.create);
router.put("/admin/promotions/:promotionId", requireAdminPermission('admin.promotions.update'), promotionValidators.promotionIdValidator,
  promotionValidators.promotionBodyValidators, validateRequest, cafePromotionController.update);
router.patch("/admin/promotions/:promotionId/active", requireAdminPermission('admin.promotions.update'), promotionValidators.activeValidator,
  validateRequest, cafePromotionController.setActive);

// Customer order access is ownership-scoped by the Customer service.
router.post("/payhere/notify", (req, res, next) => financialMaintenanceEnabled()
  ? holdPayhereNotification(req.body || {}, res, ['CAFE_ORDER']).catch(next)
  : next(), cafeOrderController.notify);
router.post("/orders/:orderId/payment", requireCustomerAuth, requireFinancialAvailability, orderValidators.orderIdValidator, validateRequest, cafeOrderController.pay);
router.post("/orders/:orderId/cancel", requireCustomerAuth, requireFinancialAvailability, orderValidators.orderIdValidator, validateRequest, cafeOrderController.cancel);
router.post("/orders", requireCustomerAuth, requireFinancialAvailability, orderValidators.customerOrderValidators, validateRequest, cafeOrderController.createCustomerOrder);
router.get("/orders/my", requireCustomerAuth, cafeOrderController.listCustomerOrders);
router.get("/orders/:orderId", requireCustomerAuth, orderValidators.orderIdValidator, validateRequest, cafeOrderController.getCustomerOrder);

// Café Staff orders use the shared Staff authorization middleware.
router.get("/admin/orders", requireAdminPermission('admin.cafe_orders.read'), orderValidators.adminListValidators, validateRequest, cafeOrderController.listAdminOrders);
router.get("/admin/orders/:orderId", requireAdminPermission('admin.cafe_orders.read'), orderValidators.orderIdValidator, validateRequest, cafeOrderController.getAdminOrder);
router.get("/admin/reports", requireAdminPermission('admin.cafe_sales.read'), reportValidators.reportValidators, validateRequest, cafeReportController.getAdminReport);

module.exports = router;
