'use strict';

const { getPodConfiguration, getCommonBookingConfiguration, savePodConfiguration } = require('../repositories/podBookingConfigurationRepository');
const { day } = require('./bookingConfigurationResolver');
const { commitments, hasScopedRevisions } = require('../repositories/bookingConfigurationRepository');
const { conflicts } = require('./bookingRulesImpactService');

const intervalValues = new Set([5, 10, 15, 30]);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const endTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bigintPattern = /^(?:0|[1-9]\d*)$/;
const maxPostgresBigint = 9223372036854775807n;
const commonFields = ['timezone', 'availabilityIntervalMinutes', 'soloHoldMinutes',
  'groupSharedDeadlineMinutes', 'paidCancellationWindowMinutes', 'maxAdvanceBookingDays', 'durations'];
const operationalFields = ['hours', 'cleaning', 'exceptions', 'changeoverDurationMinutes'];

function invalid(message = 'Invalid pod booking configuration.', field = null) {
  throw Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_POD_CONFIGURATION', field });
}

function validateRanges(ranges, field) {
  if (!Array.isArray(ranges) || ranges.length > 24) invalid(`${field} must contain at most 24 time ranges.`, field);
  let previous = '00:00';
  for (const [index, range] of ranges.entries()) {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(value => typeof value === 'string')
      || !timePattern.test(range[0]) || !endTimePattern.test(range[1]) || range[0] < previous || range[0] >= range[1]) {
      invalid(`${field}[${index}] must be an ordered start/end time range; 24:00 is allowed only as the end time.`, field);
    }
    previous = range[1];
  }
}

function normalizeExpectedVersion(value) {
  const text = typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : value;
  if (typeof text !== 'string' || !bigintPattern.test(text) || BigInt(text) > maxPostgresBigint) {
    invalid('expected_version must be a non-negative PostgreSQL bigint.', 'expected_version');
  }
  return text;
}

function effectiveConfiguration(common, pod) {
  if (!common) return structuredClone(pod);
  const result = structuredClone(pod);
  for (const field of commonFields) result[field] = structuredClone(common[field]);
  for (const field of operationalFields) result[field] = structuredClone(pod[field]);
  return result;
}

function validateConfiguration(configuration) {
  if (!configuration || Object.getPrototypeOf(configuration) !== Object.prototype) invalid('configuration must be an object.', 'configuration');
  const allowed = ['timezone', 'availabilityIntervalMinutes', 'soloHoldMinutes', 'groupSharedDeadlineMinutes', 'paidCancellationWindowMinutes', 'maxAdvanceBookingDays', 'changeoverDurationMinutes', 'durations', 'hours', 'cleaning', 'exceptions'];
  if (Object.keys(configuration).some(key => !allowed.includes(key))) invalid('configuration contains an unsupported field.', 'configuration');
  if (configuration.timezone !== 'Asia/Colombo') invalid('timezone must be Asia/Colombo.', 'timezone');
  if (!intervalValues.has(configuration.availabilityIntervalMinutes)
    || !Number.isInteger(configuration.soloHoldMinutes) || configuration.soloHoldMinutes < 3 || configuration.soloHoldMinutes > 14
    || !Number.isInteger(configuration.groupSharedDeadlineMinutes) || configuration.groupSharedDeadlineMinutes < 5 || configuration.groupSharedDeadlineMinutes > 29
    || !Number.isInteger(configuration.paidCancellationWindowMinutes) || configuration.paidCancellationWindowMinutes < 15 || configuration.paidCancellationWindowMinutes > 225 || configuration.paidCancellationWindowMinutes % 15
    || (configuration.maxAdvanceBookingDays !== null && (!Number.isInteger(configuration.maxAdvanceBookingDays) || configuration.maxAdvanceBookingDays < 0 || configuration.maxAdvanceBookingDays > 365))
    || !Number.isInteger(configuration.changeoverDurationMinutes) || configuration.changeoverDurationMinutes < 0 || configuration.changeoverDurationMinutes > 60 || configuration.changeoverDurationMinutes % 5) invalid('One or more booking policy values are outside the supported range.', 'policies');
  if (!configuration.durations || Object.getPrototypeOf(configuration.durations) !== Object.prototype) invalid('durations must be a UUID-keyed object.', 'durations');
  const durations = Object.values(configuration.durations);
  if (!durations.length || !durations.some(item => item.active === true) || new Set(durations.map(item => item.minutes)).size !== durations.length) invalid('durations must contain at least one active duration with unique minute values.', 'durations');
  for (const item of durations) if (!Number.isInteger(item.minutes) || item.minutes < 30 || item.minutes > 180 || item.minutes % 15 || typeof item.active !== 'boolean' || !Number.isInteger(item.order) || item.order < 0) invalid('Each duration needs supported minutes, an active flag and a non-negative order.', 'durations');
  if (!configuration.hours || Object.getPrototypeOf(configuration.hours) !== Object.prototype
      || Object.keys(configuration.hours).some(key => !/^[0-6]$/.test(key))) invalid('hours must use weekday keys 0 through 6.', 'hours');
  for (let weekday = 0; weekday < 7; weekday += 1) validateRanges(
    Object.hasOwn(configuration.hours, weekday) ? configuration.hours[weekday] : [], `hours.${weekday}`
  );
  if (!configuration.cleaning || Object.getPrototypeOf(configuration.cleaning) !== Object.prototype) {
    invalid('cleaning must be an object of windows.', 'cleaning');
  }
  for (const item of Object.values(configuration.cleaning)) {
    if (!item || !Number.isInteger(item.weekday) || item.weekday < 0 || item.weekday > 6 || typeof item.active !== 'boolean') {
      invalid('Each cleaning window needs a weekday and an active flag.', 'cleaning');
    }
    validateRanges([item.period], 'cleaning');
  }
  if (!configuration.exceptions || Object.getPrototypeOf(configuration.exceptions) !== Object.prototype) invalid('exceptions must be a date-keyed object.', 'exceptions');
  for (const [date, exception] of Object.entries(configuration.exceptions)) {
    try { day(date); } catch { invalid('Each exception requires a valid date.', 'exceptions'); }
    if (!exception || Object.getPrototypeOf(exception) !== Object.prototype ||
        Object.keys(exception).some(key => !['period', 'reason'].includes(key)) ||
        typeof exception.reason !== 'string' || exception.reason.length > 250 || exception.reason.includes('\0')) {
      invalid('Each exception requires a reason and hours or a full-day closure.', 'exceptions');
    }
    if (exception.period !== null) validateRanges([exception.period], 'exceptions');
  }
  return configuration;
}

function localDateTimeParts(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(new Date(value));
  const get = type => parts.find(part => part.type === type)?.value;
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { date: [get('year'), get('month'), get('day')].join('-'), weekday, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

function rangeContains(ranges, start, end) {
  return (ranges || []).some(([open, close]) => {
    const openMinutes = Number(open.slice(0, 2)) * 60 + Number(open.slice(3));
    const closeMinutes = close === '24:00' ? 1440 : Number(close.slice(0, 2)) * 60 + Number(close.slice(3));
    return start >= openMinutes && end <= closeMinutes;
  });
}

function overlaps(ranges, start, end) {
  return (ranges || []).some(([open, close]) => {
    const openMinutes = Number(open.slice(0, 2)) * 60 + Number(open.slice(3));
    const closeMinutes = close === '24:00' ? 1440 : Number(close.slice(0, 2)) * 60 + Number(close.slice(3));
    return start < closeMinutes && end > openMinutes;
  });
}

function activeBookingWouldBeInvalid(configuration, intervals = []) {
  return intervals.some(interval => {
    const start = localDateTimeParts(interval.start_time);
    const end = localDateTimeParts(interval.occupied_until || interval.end_time);
    if (start.date !== end.date && end.minutes > 0) return true;
    const endMinute = start.date === end.date ? end.minutes : 1440;
    const exception = configuration.exceptions?.[start.date];
    const hours = exception ? (exception.period === null ? [] : [exception.period]) : configuration.hours?.[start.weekday];
    if (!rangeContains(hours, start.minutes, endMinute)) return true;
    return Object.values(configuration.cleaning || {}).some(window => window.active && window.weekday === start.weekday
      && overlaps([window.period], start.minutes, endMinute));
  });
}

function createPodBookingConfigurationService({ repository = null, configurationRepository = { getPodConfiguration, getCommonBookingConfiguration, savePodConfiguration, hasScopedRevisions }, executor = null } = {}) {
  const runtimeExecutor = () => executor || require('../../../shared/db/db');
  async function update(client, podId, input, expectedVersion, hasConflict) {
    const common = await configurationRepository.getCommonBookingConfiguration?.(client);
    const proposed = effectiveConfiguration(common, input.configuration);
    validateConfiguration(proposed);
    const current = await configurationRepository.getPodConfiguration(client, podId);
    const schedulingFields = ['durations', 'hours', 'cleaning', 'exceptions', 'changeoverDurationMinutes'];
    const scheduleChanged = schedulingFields.some(field => JSON.stringify(current?.configuration?.[field]) !== JSON.stringify(proposed[field]));
    if (scheduleChanged && await hasConflict(proposed)) {
      throw Object.assign(new Error('This schedule conflicts with an existing reservation or hold.'), { statusCode: 409, code: 'BOOKING_CONFLICT' });
    }
    return configurationRepository.savePodConfiguration(client, podId, proposed, expectedVersion, input.actor);
  }
  return {
    async get(podId) {
      if (!uuidPattern.test(podId)) invalid('A valid podId is required.');
      const configuration = await configurationRepository.getPodConfiguration(runtimeExecutor(), podId);
      if (!configuration) throw Object.assign(new Error('Per-pod booking configuration is not installed.'), { statusCode: 503, code: 'CONFIGURATION_NOT_READY' });
      const common = await configurationRepository.getCommonBookingConfiguration?.(runtimeExecutor());
      return { ...configuration, configuration: effectiveConfiguration(common, configuration.configuration) };
    },
    async update(podId, input) {
      if (!uuidPattern.test(podId)) invalid('A valid podId is required.');
      if (!input || !input.configuration) invalid('A configuration and expected_version are required.', 'configuration');
      const expectedVersion = normalizeExpectedVersion(input.expected_version);
      validateConfiguration(input.configuration);
      if (await configurationRepository.hasScopedRevisions?.(runtimeExecutor())) {
        throw Object.assign(new Error('Use Booking Settings publication to change this pod schedule.'), { statusCode: 409, code: 'PUBLICATION_REQUIRED' });
      }
      if (repository) return update(runtimeExecutor(), podId, input, expectedVersion, async proposed => {
        const evidence = await repository.getPodMutationEvidence(podId);
        return evidence?.has_active_bookings && (!evidence.active_booking_intervals?.length ||
          activeBookingWouldBeInvalid(proposed, evidence.active_booking_intervals));
      });
      const client = await runtimeExecutor().connect();
      try {
        await client.query('BEGIN');
        // Reservation creation holds the same pod row while it validates and issues the hold.
        const locked = await client.query('SELECT id FROM public.pods WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [podId]);
        if (!locked.rowCount) throw Object.assign(new Error('Pod not found.'), { statusCode:404, code:'POD_NOT_FOUND' });
        const saved = await update(client, podId, input, expectedVersion, async proposed => {
          const { rows: [{ at }] } = await client.query(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at`);
          const bookings = await commitments(client, at, podId);
          return conflicts({ resolve: () => proposed }, bookings, at).length > 0;
        });
        await client.query('COMMIT');
        return saved;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
  };
}

module.exports = { createPodBookingConfigurationService, validateConfiguration };
