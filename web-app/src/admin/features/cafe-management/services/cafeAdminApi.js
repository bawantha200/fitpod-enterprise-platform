/**
 * Café Admin API adapter.
 *
 * `request` must be supplied by the caller. It should accept the shared
 * portal transport request shape and return its { data, status, headers }
 * response. The adapter deliberately does not obtain or store credentials.
 */

export class CafeAdminApiError extends Error {
  constructor(message, { status, code, fieldErrors = {} } = {}) {
    super(message);
    this.name = 'CafeAdminApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function validationFields(payload) {
  return Array.isArray(payload?.errors)
    ? Object.fromEntries(payload.errors.map((error) => [error.field, error.message]))
    : {};
}

function requestFailureMessage(error, payload) {
  if (payload?.message) return payload.message;
  const status = error?.status ?? error?.response?.status;
  if (status === 400 || error?.kind === 'input') {
    return 'The backend rejected these promotion values. Review the fields and promotion rules.';
  }
  if (status === 403 || error?.kind === 'forbidden') {
    return 'Your Admin session cannot perform this Café promotion action.';
  }
  if (status === 404) return 'This promotion could not be found. Refresh the list and try again.';
  if (status === 409) {
    return 'The promotion conflicts with an existing code or current backend data. Review the promotion and refresh the list.';
  }
  return error?.message || 'The Café service request failed.';
}

function unwrap(response) {
  const body = response?.data;
  if (body?.success !== true || !Object.hasOwn(body, 'data')) {
    throw new CafeAdminApiError(body?.message || 'The Café service returned an invalid response.', {
      status: response?.status,
      code: body?.data?.code,
      fieldErrors: validationFields(body),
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

export function mapCafePromotion(promotion) {
  if (!promotion || typeof promotion.id !== 'string'
    || typeof promotion.name !== 'string'
    || !['percentage', 'fixed_amount'].includes(promotion.discount_type)
    || !['all_items', 'selected_targets'].includes(promotion.eligibility_scope)
    || !['all_customers', 'selected_customers'].includes(promotion.audience_type)
    || typeof promotion.starts_at !== 'string' || typeof promotion.ends_at !== 'string'
    || typeof promotion.timezone_name !== 'string') {
    throw new CafeAdminApiError('The Café service returned an invalid promotion.');
  }
  const idList = (value, field) => {
    if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
      throw new CafeAdminApiError(`The Café service returned invalid ${field}.`);
    }
    return value;
  };
  return {
    id: promotion.id,
    name: promotion.name,
    description: promotion.description ?? '',
    promoCode: promotion.promo_code ?? '',
    discountType: promotion.discount_type,
    discountValue: String(promotion.discount_value),
    eligibilityScope: promotion.eligibility_scope,
    audienceType: promotion.audience_type,
    startsAt: promotion.starts_at,
    endsAt: promotion.ends_at,
    timezoneName: promotion.timezone_name,
    maxRedemptions: promotion.max_redemptions ?? null,
    perCustomerLimit: promotion.per_customer_limit ?? null,
    isActive: promotion.is_active === true,
    productIds: idList(promotion.product_ids ?? [], 'product targets'),
    categoryIds: idList(promotion.category_ids ?? [], 'category targets'),
    customerIds: idList(promotion.customer_ids ?? [], 'customer targets'),
    createdAt: promotion.created_at ?? null,
    updatedAt: promotion.updated_at ?? null,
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
    let response;
    try {
      response = await request({
        path, method,
        ...(data === undefined ? {} : { data }),
        ...(params === undefined ? {} : { params }),
      });
    } catch (error) {
      const payload = error?.response?.data ?? error?.data;
      const message = requestFailureMessage(error, payload);
      throw new CafeAdminApiError(message, {
        status: error?.status ?? error?.response?.status,
        code: payload?.data?.code ?? error?.code,
        fieldErrors: validationFields(payload),
      });
    }
    return unwrap(response);
  }

  return {
    async getPromotions() {
      return requireArray(await call('/admin/promotions'), mapCafePromotion, 'promotion');
    },
    async getPromotion(promotionId) {
      return mapCafePromotion(await call(`/admin/promotions/${encodeURIComponent(promotionId)}`));
    },
    async createPromotion(promotion) {
      return mapCafePromotion(await call('/admin/promotions', 'POST', promotion));
    },
    async updatePromotion(promotionId, promotion) {
      return mapCafePromotion(await call(`/admin/promotions/${encodeURIComponent(promotionId)}`, 'PUT', promotion));
    },
    async setPromotionActive(promotionId, isActive) {
      return mapCafePromotion(await call(`/admin/promotions/${encodeURIComponent(promotionId)}/active`, 'PATCH', { isActive }));
    },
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
