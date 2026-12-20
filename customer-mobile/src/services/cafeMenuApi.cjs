function mapCategory(category) {
  if (!category || typeof category.id !== 'string' || typeof category.name !== 'string') {
    throw new Error('The café service returned an invalid category.');
  }
  return { id: category.id, name: category.name };
}

function mapMenuItem(item) {
  const price = Number(item && item.sellingPrice);
  if (!item || typeof item.id !== 'string' || typeof item.categoryId !== 'string'
    || typeof item.name !== 'string' || !Number.isFinite(price) || typeof item.isAvailable !== 'boolean') {
    throw new Error('The café service returned an invalid menu item.');
  }
  return {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    price,
    description: item.description || '',
    imageUrl: item.imageUrl || null,
    isAvailable: item.isAvailable,
  };
}

function mapPublicCafeMenu(menu) {
  if (!menu || !Array.isArray(menu.categories) || !Array.isArray(menu.items)) {
    throw new Error('The café service returned an invalid menu.');
  }
  return { categories: menu.categories.map(mapCategory), items: menu.items.map(mapMenuItem) };
}

function createCafeMenuApi(request) {
  if (typeof request !== 'function') throw new TypeError('A café API request function is required.');
  return {
    async getMenu() {
      const response = await request('/cafe/menu');
      const body = response && response.data;
      if (!body || body.success !== true || !Object.prototype.hasOwnProperty.call(body, 'data')) {
        throw new Error((body && body.message) || 'Could not load the café menu.');
      }
      return mapPublicCafeMenu(body.data);
    },
  };
}

module.exports = { createCafeMenuApi, mapPublicCafeMenu };
