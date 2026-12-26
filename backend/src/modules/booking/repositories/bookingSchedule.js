'use strict';

const { readiness } = require('./bookingReadiness');
const { lockedTimeline } = require('./bookingConfigurationRepository');
const { localDate, day } = require('../services/bookingConfigurationResolver');

async function schedule(client, requested, optionsOnly = false) {
  if (await readiness(client) !== 'versioned') return null;
  const {plan, decision} = await lockedTimeline(client);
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

async function calendarSchedule(client) {
  if (await readiness(client) !== 'versioned') return null;
  const { plan, decision } = await lockedTimeline(client);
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
        endTime:new Date(date+'T'+end_time+':00+05:30').toISOString()}));
    const bookable = date >= today && (horizon === null || Date.parse(date)-Date.parse(today) <= horizon*86400000);
    return { ...projected, cleaningWindows, bookable };
  };
}

module.exports = { schedule, calendarSchedule };
