'use strict';

const range = (min, max, step = 1) => Array.from(
  { length: (max - min) / step + 1 }, (_, i) => min + i * step
);

const permitted = Object.freeze({
  availabilityIntervalMinutes: Object.freeze([5, 10, 15, 30]),
  durationMinutes: Object.freeze(range(30, 180, 15)),
  changeoverDurationMinutes: Object.freeze(range(0, 60, 5)),
  soloHoldMinutes: Object.freeze(range(3, 15)),
  groupSharedDeadlineMinutes: Object.freeze(range(5, 30)),
  paidCancellationWindowMinutes: Object.freeze(range(15, 240, 15)),
  maxAdvanceBookingDays: Object.freeze([null, ...range(0, 365)]),
});

const unqualified = Object.freeze({
  availabilityIntervalMinutes: 5,
  soloHoldMinutes: 3,
  changeoverDurationMinutes: 0,
});

function inspectOption(field, value) {
  const supported = Object.hasOwn(permitted, field) && permitted[field].includes(value);
  const qualified = supported && unqualified[field] !== value;
  const requiresAcknowledgment = field === 'changeoverDurationMinutes' && value === 0;
  return { supported, qualified, requiresAcknowledgment };
}

// The local acceptance launcher must also pass the separate database gate.
const publicationEnabled = process.env.NODE_ENV === 'development' &&
  process.env.FITPOD_BOOKING_PUBLICATION_BRANCH === 'br-green-sunset-ao1gag58' &&
  Boolean(process.env.FITPOD_BOOKING_PUBLISHER_DATABASE_URL);
module.exports = Object.freeze({ permitted, inspectOption, publicationEnabled, timezone: 'Asia/Colombo' });
