/**
 * Café Admin API adapter.
 *
 * `request` must be supplied by the caller. It should accept the shared
 * portal transport request shape and return its { data, status, headers }
 * response. The adapter deliberately does not obtain or store credentials.
 */

export class CafeAdminApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'CafeAdminApiError';
    this.status = status;
    this.code = code;
  }
}

function unwrap(response) {
  const body = response?.data;
  if (body?.success !== true || !Object.hasOwn(body, 'data')) {
    throw new CafeAdminApiError(body?.message || 'The Café service returned an invalid response.', {
      status: response?.status,
      code: body?.data?.code,
    });
  }
  return body.data;
}

export function mapCafeCategory(category) {
  if (!category || typeof category.id !== 'string' || typeof category.name !== 'string') {
    throw new CafeAdminApiError('The Café service returned an invalid category.');
  }
  return {
    id: category.id,
    name: category.name,
    description: category.description ?? null,
    isActive: category.isActive !== false,
    sortOrder: category.sortOrder ?? 0,
  };
}

export function mapCafeMenuItem(item) {
  if (!item || typeof item.id !== 'string' || typeof item.categoryId !== 'string'
    || typeof item.name !== 'string' || !Number.isFinite(Number(item.sellingPrice))) {
    throw new CafeAdminApiError('The Café service returned an invalid menu item.');
  }
  return {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    price: Number(item.sellingPrice),
    description: item.description ?? '',
    imageUrl: item.imageUrl ?? null,
    isAvailable: item.isAvailable === true,
  };
}

function requireArray(value, map, label) {
  if (!Array.isArray(value)) throw new CafeAdminApiError(`The Café service returned an invalid ${label} list.`);
  return value.map(map);
}

export function createCafeAdminApi(request) {
  if (typeof request !== 'function') {
    throw new TypeError('createCafeAdminApi requires an authenticated Café-namespaced request function.');
  }

  async function call(path, method = 'GET', data, params) {
    const response = await request({
      path, method,
      ...(data === undefined ? {} : { data }),
      ...(params === undefined ? {} : { params }),
    });
    return unwrap(response);
  }

  return {
    async getReport({ period, filters, timeZone }) {
      const params = {
        from: period.start,
        to: period.end,
        periodType: period.type,
        periodLabel: period.label,
        granularity: period.granularity,
        timeZone,
        categoryId: filters.categoryId ?? undefined,
        orderType: filters.source ?? undefined,
      };
      const report = await call('/admin/reports', 'GET', undefined, params);
      if (!report || !report.summary || !Array.isArray(report.trend) || !Array.isArray(report.orders)) {
        throw new CafeAdminApiError('The Café service returned an invalid report.');
      }
      return report;
    },
    async getCategories() {
      return requireArray(await call('/admin/categories'), mapCafeCategory, 'category');
    },
    async createCategory(name) {
      return mapCafeCategory(await call('/admin/categories', 'POST', { name }));
    },
    async updateCategory(categoryId, name) {
      return mapCafeCategory(await call(`/admin/categories/${encodeURIComponent(categoryId)}`, 'PATCH', { name }));
    },
    async setCategoryActive(categoryId, isActive) {
      return mapCafeCategory(await call(`/admin/categories/${encodeURIComponent(categoryId)}/active`, 'PATCH', { isActive }));
    },
    async removeCategory(categoryId) {
      try {
        return await call(`/admin/categories/${encodeURIComponent(categoryId)}`, 'DELETE');
      } catch (error) {
        if (error?.status === 409) {
          throw new CafeAdminApiError('This category cannot be removed while menu items reference it.', {
            status: 409,
            code: error.code,
          });
        }
        throw error;
      }
    },
    async getMenuItems() {
      return requireArray(await call('/admin/items'), mapCafeMenuItem, 'menu item');
    },
    async getMenuItem(itemId) {
      return mapCafeMenuItem(await call(`/admin/items/${encodeURIComponent(itemId)}`));
    },
    async createMenuItem(item) {
      return mapCafeMenuItem(await call('/admin/items', 'POST', toApiMenuItem(item)));
    },
    async updateMenuItem(itemId, item) {
      return mapCafeMenuItem(await call(`/admin/items/${encodeURIComponent(itemId)}`, 'PATCH', toApiMenuItem(item)));
    },
    async setItemAvailability(itemId, isAvailable) {
      const result = await call(`/admin/items/${encodeURIComponent(itemId)}/availability`, 'PATCH', { isAvailable });
      return mapCafeMenuItem(result);
    },
    async removeMenuItem(itemId) {
      return call(`/admin/items/${encodeURIComponent(itemId)}`, 'DELETE');
    },
  };
}

function toApiMenuItem(item) {
  return {
    name: item.name,
    categoryId: item.categoryId,
    sellingPrice: item.price,
    description: item.description,
    isAvailable: item.isAvailable,
    imageUrl: item.imageUrl || null,
  };
}
