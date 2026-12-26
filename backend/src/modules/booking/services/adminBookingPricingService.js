const repository = require('../repositories/adminBookingPricingRepository');
const { createAdminBookingPricingTransactionRunner } = repository;
const { editableFields } = require('../validators/adminBookingPricingValidators');

const MAX_PRICE_CENTS = 9999999999n;
const FULL_WEEK = [0, 1, 2, 3, 4, 5, 6];
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

const createPricingError = (statusCode, code, message, details) => Object.assign(new Error(message), {
  statusCode, code, ...(details ? { details } : {}),
});

const validPrice = (value) => {
  if (typeof value !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return false;
  const [whole, fraction = ''] = value.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0') || '0');
  return cents > 0n && cents <= MAX_PRICE_CENTS;
};

const timeToMinutes = (value) => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

const ruleDaysAreFullWeek = (days) => Array.isArray(days)
  && days.length === FULL_WEEK.length
  && new Set(days).size === FULL_WEEK.length
  && FULL_WEEK.every((day) => days.includes(day));

const assertDefaultRuleInvariant = (rules) => {
  const defaults = rules.filter((rule) => rule.is_default && rule.is_active);
  const rule = defaults[0];
  if (defaults.length !== 1 || !rule || rule.start_time != null || rule.end_time != null
    || !ruleDaysAreFullWeek(rule.applicable_days) || !validPrice(rule.price_per_hour)
    || typeof rule.rule_name !== 'string' || !rule.rule_name.trim() || rule.rule_name.trim().length > 100) {
    throw createPricingError(503, 'PRICING_CONFIGURATION_INVALID', 'The active default pricing rule is missing or invalid. Contact the system operator.');
  }
};

const validateRuleFields = (rule) => {
  if (typeof rule.rule_name !== 'string' || !rule.rule_name.trim() || rule.rule_name.trim().length > 100) {
    throw createPricingError(400, 'VALIDATION_FAILED', 'Rule name must be nonempty and 100 characters or fewer.', [{ field: 'rule_name' }]);
  }
  if (!validPrice(rule.price_per_hour)) {
    throw createPricingError(400, 'VALIDATION_FAILED', 'Hourly price must be positive and no greater than 99999999.99 with at most two decimal places.', [{ field: 'price_per_hour' }]);
  }
  if (!Array.isArray(rule.applicable_days) || !rule.applicable_days.length
    || rule.applicable_days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    || new Set(rule.applicable_days).size !== rule.applicable_days.length) {
    throw createPricingError(400, 'VALIDATION_FAILED', 'Applicable weekdays must be unique integers from 0 through 6.', [{ field: 'applicable_days' }]);
  }
  const start = timeToMinutes(rule.start_time);
  const end = timeToMinutes(rule.end_time);
  if (start === null || end === null) {
    throw createPricingError(400, 'VALIDATION_FAILED', 'Special pricing rules require valid start and end times in HH:mm format.', [{ field: 'start_time' }, { field: 'end_time' }]);
  }
  if (start >= end) {
    throw createPricingError(400, 'VALIDATION_FAILED', 'End time must be later than start time. Overnight periods are not supported.', [{ field: 'end_time' }]);
  }
  return { start, end };
};

const intervalsForStoredRule = (rule) => {
  const start = timeToMinutes(rule.start_time);
  const end = timeToMinutes(rule.end_time);
  if (start === null || end === null || start === end) return [[0, 1440]];
  if (start < end) return [[start, end]];
  // The existing booking engine can still read legacy overnight records. Treat
  // their early and late portions as occupied for the same applicable weekday.
  return [[0, end], [start, 1440]];
};

const assertNoActiveOverlap = (candidate, rules, excludeId) => {
  const candidateInterval = validateRuleFields(candidate);
  const overlaps = rules.some((rule) => {
    if (!rule.is_active || rule.is_default || String(rule.id) === String(excludeId)) return false;
    if (!Array.isArray(rule.applicable_days)
      || !rule.applicable_days.some((day) => candidate.applicable_days.includes(day))) return false;
    const intervals = intervalsForStoredRule(rule);
    return intervals.some(([start, end]) => candidateInterval.start < end && candidateInterval.end > start);
  });
  if (overlaps) {
    throw createPricingError(409, 'PRICING_RULE_OVERLAP', 'This rule overlaps an active special pricing rule on one or more selected weekdays.');
  }
};

const mapRepositoryError = (error, operationMessage) => {
  if (error.statusCode) return error;
  if (error.code === '23505') return createPricingError(409, 'PRICING_CONFLICT', 'A pricing rule conflicts with an existing unique rule.');
  return createPricingError(500, 'BOOKING_PRICING_ERROR', operationMessage);
};

const createAdminBookingPricingService = ({
  pricingRepository = repository,
  withTransaction = createAdminBookingPricingTransactionRunner(),
} = {}) => {
  const runMutation = async (operationMessage, work) => {
    try { return await withTransaction(work); }
    catch (error) { throw mapRepositoryError(error, operationMessage); }
  };

  const getValidatedRules = async (transactionRepository, podId = null) => {
    const rules = await transactionRepository.getPricingRulesForUpdate(podId);
    assertDefaultRuleInvariant(rules);
    return rules;
  };

  const requireExpectedVersion = (rule, expectedUpdatedAt) => {
    if (typeof expectedUpdatedAt !== 'string' || !timestampPattern.test(expectedUpdatedAt)
      || rule.updated_at !== expectedUpdatedAt) {
      throw createPricingError(409, 'STALE_PRICING_RULE', 'The pricing rule changed since it was loaded. Refresh and try again.');
    }
  };

  return {
    async listPricingRules(podId = null) {
      try {
        const rules = await pricingRepository.listPricingRules(podId);
        assertDefaultRuleInvariant(rules);
        return rules;
      } catch (error) { throw mapRepositoryError(error, 'Unable to retrieve pricing rules.'); }
    },

    async getPricingRule(id, podId = null) {
      try {
        const rule = await pricingRepository.getPricingRuleById(id, podId);
        if (!rule) throw createPricingError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.');
        assertDefaultRuleInvariant(await pricingRepository.listPricingRules(podId));
        return rule;
      } catch (error) { throw mapRepositoryError(error, 'Unable to retrieve the pricing rule.'); }
    },

    async createPricingRule(input, podId = null) {
      const fields = {
        rule_name: input.rule_name,
        start_time: input.start_time,
        end_time: input.end_time,
        price_per_hour: input.price_per_hour,
        applicable_days: [...input.applicable_days],
        pod_id: podId,
      };
      validateRuleFields(fields);
      fields.rule_name = fields.rule_name.trim();
      return runMutation('Unable to create the pricing rule.', async (transactionRepository) => {
        const rules = await getValidatedRules(transactionRepository, podId);
        assertNoActiveOverlap({ ...fields, is_default: false, is_active: true }, rules, null);
        const created = await transactionRepository.createPricingRule(fields);
        if (!created) throw createPricingError(500, 'BOOKING_PRICING_ERROR', 'Unable to create the pricing rule.');
        return created;
      });
    },

    async updatePricingRule(id, input, podId = null) {
      const updateFields = Object.fromEntries(Object.entries(input).filter(([field]) => editableFields.includes(field)));
      if (!Object.keys(updateFields).length) {
        throw createPricingError(400, 'VALIDATION_FAILED', 'At least one permitted pricing field is required.');
      }
      if (updateFields.rule_name !== undefined) {
        if (typeof updateFields.rule_name !== 'string') throw createPricingError(400, 'VALIDATION_FAILED', 'Rule name must be a string.');
        updateFields.rule_name = updateFields.rule_name.trim();
      }
      if (updateFields.applicable_days !== undefined) {
        if (!Array.isArray(updateFields.applicable_days)) throw createPricingError(400, 'VALIDATION_FAILED', 'Applicable weekdays must be an array.');
        updateFields.applicable_days = [...updateFields.applicable_days];
      }

      return runMutation('Unable to update the pricing rule.', async (transactionRepository) => {
        const rules = await getValidatedRules(transactionRepository, podId);
        const current = rules.find((rule) => String(rule.id) === String(id));
        if (!current) throw createPricingError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.');
        requireExpectedVersion(current, input.expected_updated_at);

        if (current.is_default && Object.keys(updateFields).some((field) => !['rule_name', 'price_per_hour'].includes(field))) {
          throw createPricingError(409, 'PROTECTED_PRICING_RULE', 'The default rule schedule and identity are protected.');
        }
        const candidate = { ...current, ...updateFields };
        if (!current.is_default) {
          validateRuleFields(candidate);
          if (candidate.is_active) assertNoActiveOverlap(candidate, rules, current.id);
        } else if ((candidate.rule_name || '').trim().length > 100 || !(candidate.rule_name || '').trim() || !validPrice(candidate.price_per_hour)) {
          throw createPricingError(400, 'VALIDATION_FAILED', 'The default rule name and hourly price must remain valid.');
        }

        const updated = await transactionRepository.updatePricingRule(id, updateFields, input.expected_updated_at, podId);
        if (!updated) throw createPricingError(409, 'STALE_PRICING_RULE', 'The pricing rule changed since it was loaded. Refresh and try again.');
        return updated;
      });
    },

    async setPricingRuleActivation(id, isActive, expectedUpdatedAt, podId = null) {
      if (typeof isActive !== 'boolean') throw createPricingError(400, 'VALIDATION_FAILED', 'is_active must be a boolean.');
      return runMutation('Unable to change pricing rule activation.', async (transactionRepository) => {
        const rules = await getValidatedRules(transactionRepository, podId);
        const current = rules.find((rule) => String(rule.id) === String(id));
        if (!current) throw createPricingError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.');
        requireExpectedVersion(current, expectedUpdatedAt);
        if (current.is_default) throw createPricingError(409, 'PROTECTED_PRICING_RULE', 'The default pricing rule must remain active.');
        if (current.is_active === isActive) return current;
        if (isActive) assertNoActiveOverlap({ ...current, is_active: true }, rules, current.id);
        const updated = await transactionRepository.setPricingRuleActive(id, isActive, expectedUpdatedAt, podId);
        if (!updated) throw createPricingError(409, 'STALE_PRICING_RULE', 'The pricing rule changed since it was loaded. Refresh and try again.');
        return updated;
      });
    },
  };
};

module.exports = {
  ...createAdminBookingPricingService(),
  createAdminBookingPricingService,
  assertDefaultRuleInvariant,
  assertNoActiveOverlap,
  validateRuleFields,
};
