const cafeService = require("../services/cafeService");

const send = (handler, statusCode = 200) => async (req, res, next) => {
  try {
    const data = await handler(req);
    return res.status(statusCode).json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

const getPublicMenu = send(() => cafeService.getPublicMenu());
const getCategories = send(() => cafeService.getCategories());
const getAdminCategories = send(() => cafeService.getAdminCategories());
const createCategory = send((req) => cafeService.createCategory(req.body), 201);
const updateCategory = send((req) => cafeService.updateCategory(req.params.categoryId, req.body));
const deleteCategory = send((req) => cafeService.deleteCategory(req.params.categoryId));
const getAdminItems = send(() => cafeService.getAdminItems());
const getAdminItem = send((req) => cafeService.getAdminItem(req.params.itemId));
const createItem = send((req) => cafeService.createItem(req.body), 201);
const updateItem = send((req) => cafeService.updateItem(req.params.itemId, req.body));
const updateAvailability = send((req) => cafeService.updateAvailability(req.params.itemId, req.body.isAvailable));
const deleteItem = send((req) => cafeService.deleteItem(req.params.itemId));

module.exports = {
  getPublicMenu,
  getCategories,
  getAdminCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getAdminItems,
  getAdminItem,
  createItem,
  updateItem,
  updateAvailability,
  deleteItem,
};
