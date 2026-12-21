/**
 * Staff walk-in menu helpers. The public Café menu endpoint already filters
 * deleted items, unavailable items, and items belonging to inactive categories.
 * These checks also protect the view if a caller supplies a broader menu DTO.
 */
export function filterAvailableWalkInMenu(menu) {
  if (!menu || !Array.isArray(menu.categories) || !Array.isArray(menu.items)) {
    throw new Error('The Café service returned an invalid menu.');
  }

  const categories = menu.categories.filter((category) => category?.isActive !== false);
  const activeCategoryIds = new Set(categories.map((category) => category.id));
  const items = menu.items.filter((item) =>
    item?.isAvailable === true && activeCategoryIds.has(item.categoryId)
  );

  return { categories, items };
}

export function createWalkInMenuLoader(menuApi) {
  if (typeof menuApi?.getMenu !== 'function') {
    throw new TypeError('A Café menu API is required.');
  }
  return async () => filterAvailableWalkInMenu(await menuApi.getMenu());
}

/** Only IDs and quantities are sent; the backend recalculates all prices. */
export function buildWalkInOrderRequest(cart, customerName, notes) {
  return {
    items: cart.map(({ menuItemId, quantity }) => ({ menuItemId, quantity })),
    customerName,
    notes,
  };
}
