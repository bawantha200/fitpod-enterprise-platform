import { createPortalTransport } from '../../../../shared/services/api/portalTransport.js';

function mapCategory(category) {
  if (!category || typeof category.id !== 'string' || typeof category.name !== 'string') {
    throw new Error('The café service returned an invalid category.');
  }
  return { id: category.id, name: category.name };
}

function mapMenuItem(item) {
  const price = Number(item?.sellingPrice);
  if (!item || typeof item.id !== 'string' || typeof item.categoryId !== 'string'
    || typeof item.name !== 'string' || !Number.isFinite(price) || typeof item.isAvailable !== 'boolean') {
    throw new Error('The café service returned an invalid menu item.');
  }
  return {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    price,
    description: item.description ?? '',
    imageUrl: item.imageUrl ?? null,
    isAvailable: item.isAvailable,
  };
}

export function mapPublicCafeMenu(menu) {
  if (!menu || !Array.isArray(menu.categories) || !Array.isArray(menu.items)) {
    throw new Error('The café service returned an invalid menu.');
  }
  return { categories: menu.categories.map(mapCategory), items: menu.items.map(mapMenuItem) };
}

export function createCafeCustomerMenuApi(request) {
  if (typeof request !== 'function') throw new TypeError('A public café API request function is required.');
  return {
    async getMenu() {
      const response = await request({ path: '/menu' });
      const body = response?.data;
      if (body?.success !== true || !Object.hasOwn(body, 'data')) {
        throw new Error(body?.message || 'Could not load the café menu.');
      }
      return mapPublicCafeMenu(body.data);
    },
  };
}

const cafeTransport = createPortalTransport('cafe');
export default createCafeCustomerMenuApi((options) => cafeTransport(options));
