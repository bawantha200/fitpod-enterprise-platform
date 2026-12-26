'use strict';

const { inspectOption, permitted } = require('../config/bookingRulesPolicy');
const requestKeys = ['soloHoldMinutes', 'groupSharedDeadlineMinutes', 'paidCancellationWindowMinutes', 'maxAdvanceBookingDays'];
const commonKeys = [...requestKeys, 'availabilityIntervalMinutes', 'durations'];
const podKeys = ['hours', 'cleaning', 'exceptions', 'changeoverDurationMinutes'];
const collections = ['hours', 'durations', 'cleaning', 'exceptions'];
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/;
function check(condition, code = 'INVALID_CONFIGURATION') {
  if (!condition) throw Object.assign(new Error(code), { code });
}
function object(value) {
  return value != null && Object.getPrototypeOf(value) === Object.prototype;
}
function fields(value, allowed) {
  check(object(value) && Object.keys(value).every(k => allowed.includes(k)));
}
function day(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value));
  return value;
}
// Repository timestamps are UTC strings with six fractional digits. Never round
// request/activation comparisons through JavaScript millisecond timestamps.
function instant(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/.test(value));
  day(value.slice(0,10));
  return value;
}
function localDate(value) {
  return new Date(Date.parse(instant(value)) + 330 * 60000).toISOString().slice(0,10);
}
function midnight(date) {
  return new Date(Date.parse(day(date) + 'T00:00:00+05:30')).toISOString().replace('000Z','000000Z');
}
function ranges(list) {
  check(Array.isArray(list));
  let last = '00:00';
  for (const pair of list) {
    check(Array.isArray(pair) && pair.length === 2 && pair.every(v =>
      typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(v)));
    check(last <= pair[0] && pair[0] < pair[1], 'INVALID_PERIOD');
    last = pair[1];
  }
}

function validate(state) {
  for (const key of Object.keys(permitted)) {
    if (key !== 'durationMinutes') check(inspectOption(key, state[key]).qualified);
  }
  for (let i = 0; i < 7; ++i) {
    ranges(state.hours[i]);
    ranges(Object.values(state.cleaning).filter(w => w.active && w.weekday === i)
      .map(w => w.period).sort());
  }
  const durations = Object.values(state.durations);
  check(durations.some(d => d.active), 'LAST_ACTIVE_DURATION');
  check(new Set(durations.map(d => d.minutes)).size === durations.length, 'DUPLICATE_DURATION');
}

function apply(state, changes, baseline, date, touched) {
  fields(changes, [...collections, ...Object.keys(permitted).filter(k => k !== 'durationMinutes')]);
  check(Object.keys(changes).length);
  for (const [key, value] of Object.entries(changes)) {
    if (!collections.includes(key)) {
      touched(key);
      state[key] = value;
      continue;
    }
    check(object(value) && (baseline || Object.keys(value).length));
    for (const [id, item] of Object.entries(value)) {
      const path = key + '/' + id;
      if (key === 'hours') {
        check(/^[0-6]$/.test(id));
        touched(path);
        state.hours[id] = item;
      } else if (key === 'exceptions') {
        check(baseline || day(id) >= date, 'EXCEPTION_BEFORE_ACTIVATION');
        day(id);
        touched(path);
        if (item === null) {
          check(Object.hasOwn(state.exceptions,id), 'MISSING_EXCEPTION');
          delete state.exceptions[id];
        } else {
          fields(item, ['period','reason']);
          check(typeof item.reason === 'string');
          if (item.period !== null) ranges([item.period]);
          state.exceptions[id] = item;
        }
      } else {
        check(uuid.test(id));
        const old = state[key][id];
        fields(item, key === 'durations' ? ['minutes','active','order'] : ['weekday','period','active']);
        check(Object.keys(item).length);
        for (const field of Object.keys(item)) touched(path + '/' + field);
        const next = { ...old, ...item };
        check(typeof next.active === 'boolean');
        if (key === 'durations') {
          check(inspectOption('durationMinutes', next.minutes).supported && (!old || old.minutes === next.minutes));
          check(Number.isSafeInteger(next.order) && next.order >= 0);
        } else {
          check(Number.isInteger(next.weekday) && next.weekday >= 0 && next.weekday <= 6);
          ranges([next.period]);
        }
        state[key][id] = next;
      }
    }
  }
  validate(state);
}

function timeline(rows, { at, version, scoped = false }) {
  instant(at);
  check(/^[1-9]\d*$/.test(version) && BigInt(version) <= BigInt(rows.length), 'MISSING_BASELINE_OR_REVISION');
  const visible = rows.filter(r => BigInt(r.version) <= BigInt(version))
    .sort((a,b) => Number(BigInt(a.version)-BigInt(b.version)));
  check(visible.length === Number(version), 'REVISION_GAP');
  const heads = new Map();
  const identities = new Map();
  const revisions = new Set();
  let previousTime = '';
  for (const [i,r] of visible.entries()) {
    check(r.schema === 1 && String(r.version) === String(i+1) && uuid.test(r.id) && uuid.test(r.change));
    check(!revisions.has(r.id), 'DUPLICATE_REVISION');
    revisions.add(r.id);
    check(instant(r.recorded) >= previousTime && r.recorded <= at, 'INVALID_VISIBILITY');
    previousTime = r.recorded;
    const prior = heads.get(r.change);
    check(i === 0 ? r.type === 'BASELINE' : ['PUBLISH','REPLACE','CANCEL'].includes(r.type));
    fields(r.changes, [...collections, ...requestKeys, 'availabilityIntervalMinutes','changeoverDurationMinutes']);
    if (r.podId != null) {
      check(i > 0 && uuid.test(r.podId));
      fields(r.changes, podKeys);
    }
    if (r.type !== 'CANCEL') check(Object.keys(r.changes).length);
    // A replacement cannot change the numeric meaning of even a superseded UUID.
    for (const [id,option] of Object.entries(r.changes.durations ?? {})) {
      if (option?.minutes === undefined) continue;
      check(!identities.has(id) || identities.get(id) === option.minutes, 'DURATION_ID_REUSED');
      identities.set(id,option.minutes);
    }
    if (['REPLACE','CANCEL'].includes(r.type)) {
      check(prior && (prior.podId ?? null) === (r.podId ?? null)
        && prior.id === r.previous && prior.type !== 'CANCEL' && prior.activation > r.recorded,
        'CHANGE_NOT_EDITABLE');
    } else check(!prior && r.previous == null);
    const date = localDate(r.activation);
    if (r.type === 'CANCEL') {
      check(!Object.keys(r.changes).length && r.activation === r.recorded);
    } else if (r.activation === r.recorded) {
      if (i && r.podId == null) fields(r.changes, scoped ? commonKeys : requestKeys);
    } else check(i && r.activation > r.recorded && midnight(date) === r.activation);
    if (i && r.changes.exceptions) {
      for (const d of Object.keys(r.changes.exceptions)) check(day(d) >= date,'EXCEPTION_BEFORE_ACTIVATION');
    }
    heads.set(r.change,r);
  }
  const events = [...heads.values()].filter(r => r.type !== 'CANCEL')
    .sort((a,b) => a.activation.localeCompare(b.activation) || Number(BigInt(a.version)-BigInt(b.version)));
  const state = { hours:{}, cleaning:{}, durations:{}, exceptions:{} };
  const seen = new Set();
  const points = [];
  for (const r of events.filter(event => event.podId == null)) {
    const date = localDate(r.activation);
    const baseline = r.type === 'BASELINE';
    if (baseline) check(collections.every(k => Object.hasOwn(r.changes,k)), 'INCOMPLETE_BASELINE');
    apply(state, r.changes, baseline, date, path => {
      if (baseline || r.activation === r.recorded) return;
      const field = date + '/' + path;
      check(!seen.has(field), 'COMPETING_CHANGE');
      seen.add(field);
    });
    points.push({ date, activation:r.activation, value:structuredClone(state) });
  }
  const current = points.findLast(p => p.activation <= at).value;
  const plan = {
    // Replacements and cancellations can only precede activation. A past
    // day's final schedule is therefore stable. Never infer issued policy here.
    calendarDay(date) {
      day(date);
      return structuredClone(points.findLast(p => p.date <= date)?.value ?? null);
    },
    resolve(workoutDate) {
      check(day(workoutDate) >= localDate(at), 'PAST_WORKOUT');
      const result = structuredClone(points.findLast(p => p.date <= workoutDate).value);
      for (const key of requestKeys) result[key] = current[key];
      return result;
    },
    forPod(podId, baseline) {
      check(object(baseline) && object(baseline.hours) && object(baseline.cleaning) && object(baseline.exceptions), 'CONFIGURATION_NOT_READY');
      const operational = structuredClone(Object.fromEntries(podKeys.map(key => [key, baseline[key]])));
      operational.hours = Object.fromEntries(Array.from({length:7}, (_, day) => [
        day, Object.hasOwn(operational.hours, day) ? operational.hours[day] : [],
      ]));
      const next = { ...structuredClone(current), ...operational };
      validate(next);
      const podPoints = [];
      const touched = new Set();
      for (const event of events.filter(row => row.podId === podId)) {
        const date = localDate(event.activation);
        apply(next, event.changes, false, date, path => {
          if (event.activation === event.recorded) return;
          const key = date + '/' + path;
          check(!touched.has(key), 'COMPETING_CHANGE');
          touched.add(key);
        });
        podPoints.push({ date, value: structuredClone(Object.fromEntries(podKeys.map(key => [key, next[key]]))) });
      }
      const lookup = date => podPoints.findLast(point => point.date <= date)?.value ?? operational;
      return {
        resolve: date => ({ ...plan.resolve(date), ...structuredClone(lookup(date)) }),
        calendarDay: date => {
          const common = plan.calendarDay(date);
          return common && { ...common, ...structuredClone(lookup(date)) };
        },
      };
    },
  };
  return plan;
}

module.exports = { timeline, check, day, localDate, midnight, requestKeys, commonKeys, podKeys };
