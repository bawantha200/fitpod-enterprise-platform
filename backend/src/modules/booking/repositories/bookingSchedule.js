'use strict';

const { readiness } = require('./bookingReadiness');
const { lockedTimeline, hasScopedRevisions } = require('./bookingConfigurationRepository');
const { localDate, day } = require('../services/bookingConfigurationResolver');
const { getPodConfiguration, getCommonBookingConfiguration } = require('./podBookingConfigurationRepository');

function utcStamp(date = new Date()) {
  return date.toISOString().replace('Z', '000Z');
}

function podPlan(configuration, decision) {
  const hours = Object.fromEntries(Array.from({ length: 7 }, (_, weekday) => [
    String(weekday), configuration.hours?.[weekday] || [],
  ]));
  return {
    resolve: () => structuredClone({ ...configuration, hours }),
    calendarDay: () => structuredClone({ ...configuration, hours }),
    decision,
  };
}

const commonFields = ['timezone', 'availabilityIntervalMinutes', 'soloHoldMinutes',
  'groupSharedDeadlineMinutes', 'paidCancellationWindowMinutes', 'maxAdvanceBookingDays', 'durations'];
const operationalFields = ['hours', 'cleaning', 'exceptions', 'changeoverDurationMinutes'];

function effectivePodConfiguration(common, pod) {
  if (!common || !pod) return pod;
  const result = { ...pod };
  for (const field of commonFields) result[field] = structuredClone(common[field]);
  for (const field of operationalFields) result[field] = structuredClone(pod[field]);
  return result;
}

async function scopedSchedule(client, podId) {
  if (!await hasScopedRevisions(client)) return null;
  try {
    const { plan, decision } = await lockedTimeline(client);
    if (!podId) return { plan, decision };
    const baseline = await getPodConfiguration(client,podId);
    return { decision:{ ...decision, podId }, plan:plan.forPod(podId,baseline?.configuration) };
  } catch (error) {
    if (error.code) error.statusCode = 503;
    throw error;
  }
}

async function schedule(client, requested, optionsOnly = false, podId) {
  const scoped = await scopedSchedule(client, podId);
  if (scoped) return resolveSchedule(scoped, requested, optionsOnly);
  const podConfiguration = podId ? await getPodConfiguration(client, podId) : null;
  if (podConfiguration?.configuration) {
    const common = await getCommonBookingConfiguration(client);
    const configuration = effectivePodConfiguration(common, podConfiguration.configuration);
    const commonVersion = common ? await client.query('SELECT configuration_version::text AS version FROM public.booking_settings WHERE id=1') : null;
    const decision = { version: commonVersion ? `${commonVersion.rows[0].version}:${podConfiguration.configuration_version}` : podConfiguration.configuration_version, at: utcStamp() };
    const today = localDate(decision.at);
    const date = requested === undefined ? today : requested;
    try { day(date); } catch {
      throw Object.assign(new Error('Invalid workout date.'), {statusCode:400});
    }
    const rules = podPlan(configuration, decision).resolve(date);
    const outside = () => Object.assign(new Error('Workout date outside the booking period.'), {statusCode:400});
    if (date < today && !optionsOnly) throw outside();
    if (!optionsOnly && rules.maxAdvanceBookingDays !== null && rules.maxAdvanceBookingDays !== undefined &&
        Date.parse(date)-Date.parse(today) > rules.maxAdvanceBookingDays * 86400000) throw outside();
    return projectSchedule(date, rules, decision);
  }
  if (await readiness(client) !== 'versioned') return null;
  return resolveSchedule(await lockedTimeline(client), requested, optionsOnly);
}

function resolveSchedule({plan,decision}, requested, optionsOnly) {
  const today = localDate(decision.at);
  const date = requested === undefined ? today : requested;
  try { day(date); } catch {
    throw Object.assign(new Error('Invalid workout date.'), {statusCode:400});
  }
  const outside = () => Object.assign(new Error('Workout date outside the booking period.'), {statusCode:400});
  if (date < today && !optionsOnly) throw outside();
  const rules = plan.resolve(date < today ? today : date);
  if (!optionsOnly && rules.maxAdvanceBookingDays !== null &&
      Date.parse(date)-Date.parse(today) > rules.maxAdvanceBookingDays * 86400000) throw outside();
  return projectSchedule(date,rules,decision);
}

function projectSchedule(date,rules,decision) {
  const weekday = new Date(date).getUTCDay();
  const hours = ([open_time,close_time]) => ({open_time,close_time});
  const exception = rules.exceptions[date];
  const durations = Object.entries(rules.durations).filter(([,d])=>d.active)
    .map(([id,d])=>({id,duration_minutes:d.minutes,display_label:d.minutes+' minutes',sort_order:d.order}))
    .sort((a,b)=>a.sort_order-b.sort_order || a.duration_minutes-b.duration_minutes);
  return {
    decision, rules, durations,
    settings:{timezone:'Asia/Colombo', availability_interval_minutes:rules.availabilityIntervalMinutes,
      changeover_duration_minutes:rules.changeoverDurationMinutes, hold_duration_minutes:rules.soloHoldMinutes,
      group_booking_expiry_minutes:rules.groupSharedDeadlineMinutes},
    operatingHours:rules.hours[weekday].map(hours),
    cleaningWindows:Object.values(rules.cleaning).filter(w=>w.active && w.weekday===weekday)
      .map(({period:[start_time,end_time]})=>({start_time,end_time})),
    scheduleException:exception ? {is_closed:!exception.period,reason:exception.reason,
      ...(exception.period ? hours(exception.period) : {})} : null,
  };
}

async function calendarSchedule(client, podId) {
  const scoped = await scopedSchedule(client, podId);
  if (scoped) return projectCalendar(scoped);
  const podConfiguration = podId ? await getPodConfiguration(client, podId) : null;
  if (podConfiguration?.configuration) {
    const common = await getCommonBookingConfiguration(client);
    const configuration = effectivePodConfiguration(common, podConfiguration.configuration);
    const commonVersion = common ? await client.query('SELECT configuration_version::text AS version FROM public.booking_settings WHERE id=1') : null;
    const decision = { version: commonVersion ? `${commonVersion.rows[0].version}:${podConfiguration.configuration_version}` : podConfiguration.configuration_version, at: utcStamp() };
    return projectCalendar({ plan:podPlan(configuration, decision), decision });
  }
  if (await readiness(client) !== 'versioned') return null;
  return projectCalendar(await lockedTimeline(client));
}

function projectCalendar({ plan, decision }) {
  const today = localDate(decision.at);
  const horizon = plan.resolve(today).maxAdvanceBookingDays;
  return date => {
    const rules = plan.calendarDay(date);
    if (!rules) return { unknown:true };
    const projected = projectSchedule(date,rules,decision);
    const weekday = new Date(date).getUTCDay();
    const cleaningWindows = Object.entries(rules.cleaning)
      .filter(([,w]) => w.active && w.weekday === weekday)
      .map(([id,{period:[start_time,end_time]}]) => ({id,start_time,end_time,
        startTime:new Date(date+'T'+start_time+':00+05:30').toISOString(),
        endTime:new Date(Date.parse(date+'T00:00:00+05:30') +
          (Number(end_time.slice(0,2))*60 + Number(end_time.slice(3)))*60000).toISOString()}));
    const bookable = date >= today && (horizon === null || Date.parse(date)-Date.parse(today) <= horizon*86400000);
    return { ...projected, cleaningWindows, bookable };
  };
}

module.exports = { schedule, calendarSchedule };
