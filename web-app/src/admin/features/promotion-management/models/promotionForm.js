export function parseUuidList(value) {
  return String(value ?? '')
    .split(/[\s,;]+/)
    .map((id) => id.trim())
    .filter(Boolean);
}

function partsAt(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  return Object.fromEntries(parts.filter((part) => part.type !== 'literal')
    .map((part) => [part.type, Number(part.value)]));
}

export function localDateTimeToIso(value, timeZone) {
  const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!match) throw new Error('Enter a valid start and end date/time.');
  const target = match.slice(1).map(Number);
  const [year, month, day, hour, minute] = target;
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const normalized = new Date(wallClockAsUtc);
  if (normalized.getUTCFullYear() !== year || normalized.getUTCMonth() + 1 !== month
    || normalized.getUTCDate() !== day || normalized.getUTCHours() !== hour
    || normalized.getUTCMinutes() !== minute) {
    throw new Error('Enter a valid calendar date and time.');
  }
  let candidate = wallClockAsUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = partsAt(candidate, timeZone);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const adjustment = wallClockAsUtc - represented;
    if (adjustment === 0) return new Date(candidate).toISOString();
    candidate += adjustment;
  }
  throw new Error('That local time does not exist in the selected timezone. Choose another time.');
}

export function instantToLocalDateTime(value, timeZone) {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return '';
  const parts = partsAt(instant, timeZone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

export function promotionToForm(promotion) {
  const timeZone = promotion.timezoneName || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return {
    name: promotion.name,
    description: promotion.description || '',
    promoCode: promotion.promoCode || '',
    discountType: promotion.discountType,
    discountValue: String(promotion.discountValue),
    eligibilityScope: promotion.eligibilityScope,
    audienceType: promotion.audienceType,
    startsAt: instantToLocalDateTime(promotion.startsAt, timeZone),
    endsAt: instantToLocalDateTime(promotion.endsAt, timeZone),
    timezoneName: timeZone,
    maxRedemptions: promotion.maxRedemptions == null ? '' : String(promotion.maxRedemptions),
    perCustomerLimit: promotion.perCustomerLimit == null ? '' : String(promotion.perCustomerLimit),
    isActive: promotion.isActive === true,
    productIds: [...promotion.productIds],
    categoryIds: [...promotion.categoryIds],
    customerIdsText: promotion.customerIds.join('\n'),
  };
}

export function emptyPromotionForm(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC') {
  return {
    name: '', description: '', promoCode: '', discountType: 'percentage', discountValue: '',
    eligibilityScope: 'all_items', audienceType: 'all_customers', startsAt: '', endsAt: '',
    timezoneName: timeZone, maxRedemptions: '', perCustomerLimit: '', isActive: false,
    productIds: [], categoryIds: [], customerIdsText: '',
  };
}

function limitValue(value, field, errors) {
  if (String(value ?? '').trim() === '') return null;
  if (!/^\d+$/.test(String(value)) || Number(value) < 1) {
    errors[field] = 'Enter a positive whole number or leave this blank.';
    return null;
  }
  return Number(value);
}

export function validatePromotionForm(form) {
  const errors = {};
  const discountValue = String(form.discountValue ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(discountValue) || Number(discountValue) <= 0) {
    errors.discountValue = 'Enter a positive amount with up to two decimal places.';
  } else if (form.discountType === 'percentage' && Number(discountValue) > 100) {
    errors.discountValue = 'A percentage discount cannot exceed 100%.';
  }
  if (!String(form.name ?? '').trim()) errors.name = 'Promotion name is required.';
  if (!form.timezoneName?.trim()) errors.timezoneName = 'Select a timezone.';

  let startsAt;
  let endsAt;
  try {
    startsAt = localDateTimeToIso(form.startsAt, form.timezoneName);
  } catch (error) {
    errors.startsAt = error.message;
  }
  try {
    endsAt = localDateTimeToIso(form.endsAt, form.timezoneName);
  } catch (error) {
    errors.endsAt = error.message;
  }
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    errors.endsAt = 'End date/time must be after the start date/time.';
  }

  const customerIds = parseUuidList(form.customerIdsText);
  if (new Set(customerIds.map((id) => id.toLowerCase())).size !== customerIds.length) {
    errors.customerIdsText = 'Customer IDs must not be repeated.';
  } else if (customerIds.some((id) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) {
    errors.customerIdsText = 'Enter valid customer profile UUIDs, separated by commas or lines.';
  }
  if (form.eligibilityScope === 'selected_targets' && !form.productIds.length && !form.categoryIds.length) {
    errors.targets = 'Select at least one product or category.';
  }
  if (form.audienceType === 'selected_customers' && !customerIds.length) {
    errors.customerIdsText = 'Add at least one customer profile UUID.';
  }

  const maxRedemptions = limitValue(form.maxRedemptions, 'maxRedemptions', errors);
  const perCustomerLimit = limitValue(form.perCustomerLimit, 'perCustomerLimit', errors);
  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      name: form.name.trim(),
      description: form.description.trim() || null,
      promoCode: form.promoCode.trim() || null,
      discountType: form.discountType,
      discountValue: Number(discountValue).toFixed(2),
      eligibilityScope: form.eligibilityScope,
      audienceType: form.audienceType,
      startsAt,
      endsAt,
      timezoneName: form.timezoneName.trim(),
      maxRedemptions,
      perCustomerLimit,
      isActive: form.isActive === true,
      productIds: form.eligibilityScope === 'selected_targets' ? [...form.productIds] : [],
      categoryIds: form.eligibilityScope === 'selected_targets' ? [...form.categoryIds] : [],
      customerIds: form.audienceType === 'selected_customers' ? customerIds : [],
    },
  };
}
