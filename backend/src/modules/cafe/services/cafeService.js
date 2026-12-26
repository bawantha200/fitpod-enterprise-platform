const cafeRepository = require("../repositories/cafeRepository");

const serviceError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const cleanText = (value) => typeof value === "string" ? value.trim() : value;
const categoryDto = (row) => ({
  id: row.id,
  name: row.name,
  description: row.description,
  isActive: row.is_active,
  sortOrder: row.sort_order,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const itemDto = (row) => ({
  id: row.id,
  name: row.name,
  categoryId: row.category_id,
  category: row.category_name ?? row.category ?? null,
  categoryName: row.category_name ?? row.category ?? null,
  categoryInfo: row.category_id && row.category_name ? {
    id: row.category_id,
    name: row.category_name,
    description: row.category_description ?? null,
    isActive: row.category_is_active ?? true,
    sortOrder: row.category_sort_order ?? null,
  } : null,
  categoryIsActive: row.category_is_active ?? undefined,
  description: row.description,
  sellingPrice: Number(row.selling_price),
  imageUrl: row.image_url ?? null,
  isAvailable: row.is_available,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const validateImageUrl = (value) => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 2048) throw serviceError("imageUrl must be a valid HTTPS URL no longer than 2048 characters.");
  let parsed;
  try { parsed = new URL(value); } catch { throw serviceError("imageUrl must be a valid HTTPS URL."); }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw serviceError("imageUrl must use HTTPS and must not contain credentials.");
  }
  return parsed.toString();
};

const normalizeCategoryInput = (input, current = {}) => {
  const has = (key) => Object.prototype.hasOwnProperty.call(input, key);
  const name = has("name") ? cleanText(input.name) : current.name;
  if (!name || typeof name !== "string") throw serviceError("Category name is required.");
  if ([...name].length > 100) throw serviceError("Category name cannot exceed 100 characters.");
  const description = has("description") ? (input.description == null ? null : cleanText(input.description)) : current.description ?? null;
  const sortOrder = has("sortOrder") ? Number(input.sortOrder) : current.sortOrder ?? current.sort_order ?? 0;
  const isActive = has("isActive") ? input.isActive : (current.isActive ?? current.is_active ?? true);
  if (description !== null && typeof description !== "string") throw serviceError("Category description must be a string or null.");
  if (!Number.isInteger(sortOrder)) throw serviceError("sortOrder must be an integer.");
  if (sortOrder < -2147483648 || sortOrder > 2147483647) throw serviceError("sortOrder exceeds the database integer range.");
  if (typeof isActive !== "boolean") throw serviceError("isActive must be a boolean.");
  return { name, description, isActive, sortOrder };
};

const categoryExists = async (id, activeOnly = false) => {
  const category = await cafeRepository.findCategoryById(id, { activeOnly });
  if (!category) throw serviceError("Category not found or inactive.", 404);
  return category;
};

const normalizeItemInput = async (input, current = null, { requireActiveCategory = false } = {}) => {
  const merged = { ...(current || {}), ...input };
  const name = cleanText(merged.name);
  if (typeof name !== "string" || !name) throw serviceError("Item name is required.");
  if ([...name].length > 150) throw serviceError("Item name cannot exceed 150 characters.");
  const categoryId = merged.categoryId ?? merged.category_id;
  if (!categoryId) throw serviceError("A categoryId is required.");
  const category = await categoryExists(categoryId, requireActiveCategory);
  const sellingPrice = Number(merged.sellingPrice ?? merged.selling_price);
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) throw serviceError("sellingPrice must be greater than zero.");
  if (sellingPrice > 99999999.99 || Number(sellingPrice.toFixed(2)) !== sellingPrice) {
    throw serviceError("sellingPrice must fit eight whole digits and two decimal places.");
  }
  const description = merged.description == null ? null : cleanText(merged.description);
  if (description !== null && typeof description !== "string") throw serviceError("Description must be a string or null.");
  const isAvailable = merged.isAvailable ?? merged.is_available ?? true;
  if (typeof isAvailable !== "boolean") throw serviceError("isAvailable must be a boolean.");
  return {
    categoryId,
    category: category.name,
    name,
    description,
    sellingPrice,
    imageUrl: validateImageUrl(merged.imageUrl !== undefined ? merged.imageUrl : merged.image_url),
    isAvailable,
  };
};

const getPublicMenu = async () => {
  const menu = await cafeRepository.listPublicMenu();
  return {
    categories: menu.categories.map(categoryDto),
    items: menu.items.map(itemDto),
  };
};

const getCategories = async () => (await cafeRepository.listCategories({ activeOnly: true })).map(categoryDto);
const getAdminCategories = async () => (await cafeRepository.listCategories()).map(categoryDto);

const createCategory = async (input) => {
  const result = await cafeRepository.createCategory(normalizeCategoryInput(input));
  if (result.duplicate) throw serviceError("A category with this name already exists.", 409);
  return categoryDto(result.category);
};

const updateCategory = async (id, input) => {
  const current = await cafeRepository.findCategoryById(id);
  if (!current) throw serviceError("Category not found.", 404);
  const values = normalizeCategoryInput(input, categoryDto(current));
  const result = await cafeRepository.updateCategory(id, values);
  if (result.notFound) throw serviceError("Category not found.", 404);
  if (result.duplicate) throw serviceError("A category with this name already exists.", 409);
  return categoryDto(result.category);
};

const deleteCategory = async (id) => {
  const result = await cafeRepository.deleteCategory(id);
  if (result.notFound) throw serviceError("Category not found.", 404);
  if (result.referenced) throw serviceError("Menu items or order history reference this category. Deactivate it instead.", 409);
  return { id, deleted: true };
};

const getAdminItems = async () => (await cafeRepository.listItems()).map(itemDto);
const getAdminItem = async (id) => {
  const item = await cafeRepository.findItemById(id);
  if (!item) throw serviceError("Menu item not found.", 404);
  return itemDto(item);
};

const createItem = async (input) => itemDto(await cafeRepository.createItem(await normalizeItemInput(input, null, { requireActiveCategory: true })));

const updateItem = async (id, input) => {
  const current = await cafeRepository.findItemById(id);
  if (!current) throw serviceError("Menu item not found.", 404);
  // Absence of imageUrl preserves the current value; explicit null/empty clears it.
  const itemInput = { ...input };
  if (!Object.prototype.hasOwnProperty.call(input, "imageUrl") && !Object.prototype.hasOwnProperty.call(input, "image_url")) {
    itemInput.imageUrl = current.image_url;
  }
  const requestedCategoryId = itemInput.categoryId ?? itemInput.category_id;
  const updated = await cafeRepository.updateItem(id, await normalizeItemInput(itemInput, current, {
    requireActiveCategory: Boolean(requestedCategoryId && requestedCategoryId !== current.category_id),
  }));
  if (!updated) throw serviceError("Menu item not found.", 404);
  return itemDto(updated);
};

const updateAvailability = async (id, isAvailable) => {
  if (typeof isAvailable !== "boolean") throw serviceError("isAvailable must be a boolean.");
  const updated = await cafeRepository.updateAvailability(id, isAvailable);
  if (!updated) throw serviceError("Menu item not found.", 404);
  return itemDto(updated);
};

const deleteItem = async (id) => {
  const removed = await cafeRepository.softDeleteItem(id);
  if (!removed) throw serviceError("Menu item not found.", 404);
  return { id: removed.id, deleted: true };
};

module.exports = {
  validateImageUrl,
  normalizeCategoryInput,
  normalizeItemInput,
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
