const { body, param } = require("express-validator");

const validateCategoryId = param("categoryId")
  .isUUID()
  .withMessage("categoryId must be a valid UUID");

const validateItemId = param("itemId")
  .isUUID()
  .withMessage("itemId must be a valid UUID");

const categoryBody = () => [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Category name is required"),
  body("description")
    .optional({ nullable: true })
    .isString()
    .withMessage("Description must be a string"),
  body("sortOrder")
    .optional()
    .isInt()
    .withMessage("sortOrder must be an integer"),
  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("isActive must be a boolean"),
];

const createCategoryValidator = categoryBody();
const updateCategoryValidator = [
  validateCategoryId,
  ...categoryBody().map((validator) => validator.optional()),
  body().custom((value) => {
    if (!value || !["name", "description", "sortOrder", "isActive"].some((key) => Object.hasOwn(value, key))) {
      throw new Error("At least one category field must be provided");
    }
    return true;
  }),
];

const itemBody = () => [
  body("name").trim().notEmpty().withMessage("Item name is required"),
  body("categoryId").isUUID().withMessage("A valid categoryId is required"),
  body("sellingPrice").isFloat({ gt: 0 }).withMessage("sellingPrice must be greater than zero"),
  body("description").optional({ nullable: true }).isString().withMessage("Description must be a string"),
  body("isAvailable").optional().isBoolean().withMessage("isAvailable must be a boolean"),
  body("imageUrl").optional({ nullable: true, checkFalsy: true }).isURL({ protocols: ["https"], require_protocol: true, require_tld: true }).withMessage("imageUrl must be a valid HTTPS URL").custom((value) => {
    const parsed = new URL(value);
    if (parsed.username || parsed.password || value.length > 2048) throw new Error("imageUrl must not contain credentials and must be 2048 characters or fewer");
    return true;
  }),
];

const createItemValidator = itemBody();
const updateItemValidator = [
  validateItemId,
  ...itemBody().map((validator) => validator.optional()),
  body().custom((value) => {
    if (!value || !["name", "categoryId", "sellingPrice", "description", "isAvailable", "imageUrl"].some((key) => Object.hasOwn(value, key))) {
      throw new Error("At least one menu item field must be provided");
    }
    return true;
  }),
];

const availabilityValidator = [
  validateItemId,
  body("isAvailable").isBoolean().withMessage("isAvailable must be a boolean"),
];

const categoryActiveValidator = [
  validateCategoryId,
  body("isActive").isBoolean().withMessage("isActive must be a boolean"),
];

module.exports = {
  validateCategoryId,
  validateItemId,
  createCategoryValidator,
  updateCategoryValidator,
  createItemValidator,
  updateItemValidator,
  availabilityValidator,
  categoryActiveValidator,
};
