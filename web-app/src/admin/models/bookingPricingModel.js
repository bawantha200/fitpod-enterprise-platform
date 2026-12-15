export const bookingPricingApiAvailable = false;
const runtimeEnv = import.meta.env || {};
export const bookingPricingDemoEnabled = runtimeEnv.DEV
  && runtimeEnv.VITE_ADMIN_BOOKING_PRICING_DEMO === 'true';

export const weekdays = [
  { value: 0, label: 'Sunday', shortLabel: 'Sun' },
  { value: 1, label: 'Monday', shortLabel: 'Mon' },
  { value: 2, label: 'Tuesday', shortLabel: 'Tue' },
  { value: 3, label: 'Wednesday', shortLabel: 'Wed' },
  { value: 4, label: 'Thursday', shortLabel: 'Thu' },
  { value: 5, label: 'Friday', shortLabel: 'Fri' },
  { value: 6, label: 'Saturday', shortLabel: 'Sat' },
];

export const createDevelopmentPricingRules = () => [
  {
    id: 'demo-pricing-default', rule_name: 'Default Booking Price', start_time: null,
    end_time: null, price_per_hour: '2000.00', is_default: true, is_active: true,
    applicable_days: [0, 1, 2, 3, 4, 5, 6], created_at: '2026-11-23T15:39:26.011000Z',
    updated_at: '2026-11-23T15:39:26.011000Z',
  },
  {
    id: 'demo-pricing-weekday-evening', rule_name: 'Weekday Evening', start_time: '17:00',
    end_time: '21:00', price_per_hour: '2500.00', is_default: false, is_active: true,
    applicable_days: [1, 2, 3, 4, 5], created_at: '2026-11-24T08:00:00.000000Z',
    updated_at: '2026-11-24T08:00:00.000000Z',
  },
  {
    id: 'demo-pricing-weekend-morning', rule_name: 'Weekend Morning', start_time: '08:00',
    end_time: '12:00', price_per_hour: '2250.50', is_default: false, is_active: false,
    applicable_days: [0, 6], created_at: '2026-11-25T08:00:00.000000Z',
    updated_at: '2026-11-25T08:00:00.000000Z',
  },
];

export const emptyPricingRuleForm = () => ({
  rule_name: '', price_per_hour: '', applicable_days: [], start_time: '', end_time: '',
});

export const toPricingRuleForm = (rule) => ({
  rule_name: rule.rule_name,
  price_per_hour: rule.price_per_hour,
  applicable_days: [...rule.applicable_days],
  start_time: rule.start_time || '',
  end_time: rule.end_time || '',
});

export const validatePrice = (price) => {
  if (typeof price !== 'string' || !/^\d+(?:\.\d{1,2})?$/.test(price.trim())) {
    return 'Enter a positive price with no more than two decimal places.';
  }
  const [whole] = price.trim().split('.');
  if (whole.length > 8 || Number(price) > 99999999.99) return 'Price cannot exceed LKR 99,999,999.99.';
  if (!/[1-9]/.test(price)) return 'Price must be greater than zero.';
  return '';
};

const isValidApplicableDays = (days) => Array.isArray(days)
  && days.length > 0
  && days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)
  && new Set(days).size === days.length;

const timeToMinutes = (value) => {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
};

export const validatePricingRule = (form, { isDefault = false, rules = [], excludeId = null } = {}) => {
  const errors = {};
  const name = typeof form.rule_name === 'string' ? form.rule_name.trim() : '';
  if (!name) errors.rule_name = 'Rule name is required.';
  else if (name.length > 100) errors.rule_name = 'Rule name must be 100 characters or fewer.';

  const priceError = validatePrice(form.price_per_hour);
  if (priceError) errors.price_per_hour = priceError;

  if (!isValidApplicableDays(form.applicable_days)) {
    errors.applicable_days = 'Select at least one unique day from Sunday (0) through Saturday (6).';
  }

  if (isDefault) {
    if (form.start_time || form.end_time) errors.time = 'The default rule must not have start or end times.';
    if (isValidApplicableDays(form.applicable_days) && form.applicable_days.length !== 7) {
      errors.applicable_days = 'The default rule must apply to all seven days.';
    }
  } else {
    const start = timeToMinutes(form.start_time);
    const end = timeToMinutes(form.end_time);
    if (start === null || end === null) errors.time = 'Enter a valid start time and end time.';
    else if (start >= end) errors.time = 'End time must be later than start time. Overnight periods are not supported.';

    if (!errors.time && isValidApplicableDays(form.applicable_days)) {
      const overlaps = rules.some((rule) => {
        if (!rule.is_active || rule.is_default || rule.id === excludeId) return false;
        if (!rule.applicable_days.some((day) => form.applicable_days.includes(day))) return false;
        const existingStart = timeToMinutes(rule.start_time);
        const existingEnd = timeToMinutes(rule.end_time);
        return existingStart !== null && existingEnd !== null && existingStart < end && existingEnd > start;
      });
      if (overlaps) errors.time = 'This period overlaps an active special rule on one or more selected days.';
    }
  }
  return errors;
};

export const filterPricingRules = (rules, { search = '', status = 'all', type = 'all' } = {}) => {
  const query = search.trim().toLocaleLowerCase();
  return rules.filter((rule) => (!query || rule.rule_name.toLocaleLowerCase().includes(query))
    && (status === 'all' || (status === 'active' ? rule.is_active : !rule.is_active))
    && (type === 'all' || (type === 'default' ? rule.is_default : !rule.is_default)));
};

export const summarizePricingRules = (rules) => ({
  defaultPrice: rules.find((rule) => rule.is_default && rule.is_active)?.price_per_hour || null,
  total: rules.length,
  active: rules.filter((rule) => rule.is_active).length,
  inactive: rules.filter((rule) => !rule.is_active).length,
});

export const formatPricingCount = (count, dataAvailable) => dataAvailable ? count : '—';

export const addPricingRule = (rules, form, id = `demo-pricing-${Date.now()}`) => {
  const timestamp = new Date().toISOString();
  return [...rules, {
    id, rule_name: form.rule_name.trim(), start_time: form.start_time, end_time: form.end_time,
    price_per_hour: normalizePrice(form.price_per_hour), is_default: false, is_active: true,
    applicable_days: [...form.applicable_days], created_at: timestamp, updated_at: timestamp,
  }];
};

export const editPricingRule = (rules, id, form) => rules.map((rule) => {
  if (rule.id !== id) return rule;
  const timestamp = new Date().toISOString();
  return {
    ...rule,
    rule_name: form.rule_name.trim(),
    price_per_hour: normalizePrice(form.price_per_hour),
    ...(rule.is_default ? {} : {
      start_time: form.start_time,
      end_time: form.end_time,
      applicable_days: [...form.applicable_days],
    }),
    updated_at: timestamp,
  };
});

export const setPricingRuleActive = (rules, id, isActive) => rules.map((rule) => (
  rule.id === id && !rule.is_default ? { ...rule, is_active: isActive, updated_at: new Date().toISOString() } : rule
));

export const formatPrice = (price) => `LKR ${Number(price).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const formatApplicableDays = (days) => days.length === 7
  ? 'Every day'
  : weekdays.filter((day) => days.includes(day.value)).map((day) => day.shortLabel).join(', ');

function normalizePrice(value) {
  const [whole, fraction = ''] = value.trim().split('.');
  return `${whole}.${fraction.padEnd(2, '0')}`;
}
