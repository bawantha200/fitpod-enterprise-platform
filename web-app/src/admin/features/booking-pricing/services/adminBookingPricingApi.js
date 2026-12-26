const timestampToken = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const priceToken = /^\d{1,8}(?:\.\d{1,2})?$/;

export class BookingPricingApiError extends Error {
  constructor(kind, status) {
    super('Booking pricing request failed.');
    this.name = 'BookingPricingApiError';
    this.kind = kind;
    this.status = status;
  }
}

function debugPricingFailure(stage, error) {
  if (import.meta.env?.DEV) {
    console.debug('[Admin Booking Pricing]', {
      stage,
      kind: error?.kind || error?.name || 'unknown',
      status: error?.status,
    });
  }
}

export function bookingPricingErrorMessage(error) {
  if (error?.kind === 'cancelled') return '';
  if (error?.status === 400 || error?.kind === 'input') return 'Review the rule fields and correct any invalid values.';
  if (error?.status === 401 || error?.kind === 'unauthorized') return 'Your Admin session has expired. Sign in again to continue.';
  if (error?.status === 403 || error?.kind === 'forbidden') return 'Your account is not authorized to manage booking pricing.';
  if (error?.status === 404) return 'This pricing rule no longer exists. Refresh the list before continuing.';
  if (error?.status === 409) return 'The pricing rule overlaps another active rule or changed since you loaded it. Refresh and review the latest rules before trying again.';
  if (error?.status === 503) return 'Booking pricing is temporarily unavailable. Retry in a moment or contact the system operator.';
  if (error?.status === 500 || error?.kind === 'failed' || error?.kind === 'response') return 'The server could not complete the pricing request. Your changes were not applied.';
  if (error?.kind === 'network' || error?.kind === 'unavailable' || !error?.status) return 'Could not reach the booking pricing service. Check the connection and retry.';
  return 'The booking pricing request could not be completed.';
}

function validateRule(rule) {
  if (!rule || typeof rule.id !== 'string' || typeof rule.rule_name !== 'string'
    || rule.rule_name.length > 100 || !(rule.start_time === null || typeof rule.start_time === 'string')
    || !(rule.end_time === null || typeof rule.end_time === 'string')
    || typeof rule.price_per_hour !== 'string' || !priceToken.test(rule.price_per_hour)
    || typeof rule.is_default !== 'boolean' || typeof rule.is_active !== 'boolean'
    || !Array.isArray(rule.applicable_days) || typeof rule.created_at !== 'string'
    || typeof rule.updated_at !== 'string' || !timestampToken.test(rule.updated_at)) {
    throw new BookingPricingApiError('response');
  }
  return rule;
}

function unwrap(response, list = false) {
  if (response?.success !== true || (list ? !Array.isArray(response.data) : !response.data)) {
    throw new BookingPricingApiError('response');
  }
  return list ? response.data.map(validateRule) : validateRule(response.data);
}

export function createAdminBookingPricingApi(request) {
  async function send(path, method = 'GET', data, signal, podId) {
    try {
      return (await request({ path, method, data, signal, ...(podId ? { params: { podId } } : {}) })).data;
    } catch (error) {
      if (error?.kind === 'cancelled') throw error;
      debugPricingFailure('transport-request', error);
      throw new BookingPricingApiError(error?.kind ?? 'unavailable', error?.status);
    }
  }

  return {
    async listPricingRules(signal, podId) {
      try { return unwrap(await send('/booking-pricing', 'GET', undefined, signal, podId), true); }
      catch (error) { debugPricingFailure('list-pricing-rules', error); throw error; }
    },
    async getPricingRule(id, signal, podId) {
      return unwrap(await send(`/booking-pricing/${encodeURIComponent(id)}`, 'GET', undefined, signal, podId));
    },
    async createPricingRule(fields, signal, podId) {
      return unwrap(await send('/booking-pricing', 'POST', fields, signal, podId));
    },
    async updatePricingRule(id, fields, expectedUpdatedAt, signal, podId) {
      return unwrap(await send(`/booking-pricing/${encodeURIComponent(id)}`, 'PATCH', {
        ...fields, expected_updated_at: expectedUpdatedAt,
      }, signal, podId));
    },
    async setPricingRuleActivation(id, isActive, expectedUpdatedAt, signal, podId) {
      return unwrap(await send(`/booking-pricing/${encodeURIComponent(id)}/activation`, 'PATCH', {
        is_active: isActive, expected_updated_at: expectedUpdatedAt,
      }, signal, podId));
    },
  };
}
