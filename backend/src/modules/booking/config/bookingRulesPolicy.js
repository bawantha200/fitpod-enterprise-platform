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

// No environment or request override. Database insert barrier is independent.
module.exports = Object.freeze({ permitted, inspectOption, publicationEnabled: false, timezone: 'Asia/Colombo' });
