'use strict';

const { timeline, localDate, midnight } = require('./bookingConfigurationResolver');

function isProtected(row, at) {
  if (row.verifying) return true;
  if (['CONFIRMED','COMPLETED'].includes(row.status)) {
    return !row.until || row.until > at;
  }
  if (row.status !== 'PENDING') return false;
  return !row.hold || row.hold > at || row.review > at || row.invitation > at;
}

function conflicts(plan, commitments, at) {
  const issues = [];
  for (const b of commitments) {
    if (!isProtected(b, at)) continue;
    const issue = code => issues.push({ id:b.id, date:b.date, code });
    if (!b.until || !b.entitlement || b.missingAnchor || b.end === 'INVALID' ||
        (['CONFIRMED','COMPLETED'].includes(b.status) && !b.paid) ||
        (b.status === 'PENDING' && !b.hold) ||
        (b.group && b.status === 'PENDING' && (!b.review || !b.invitation ||
          (b.shared && (b.review !== b.invitation || b.review !== b.hold))))) {
      issue('UNRESOLVED_COMMITMENT');
      continue;
    }
    if (b.until <= at) continue;
    if (b.date < localDate(at)) {
      issue('UNRESOLVED_COMMITMENT');
      continue;
    }
    const config = plan.resolve(b.date);
    const weekday = new Date(b.date).getUTCDay();
    const exception = config.exceptions[b.date];
    const periods = exception ? (exception.period ? [exception.period] : []) : (config.hours[weekday] ?? []);
    // Compare the issued half-open occupancy, never the proposed global buffer.
    const fits = periods.some(([open,close]) => open <= b.start && b.end <= close + ':00.000000');
    const cleaning = Object.values(config.cleaning).some(w => w.active && w.weekday === weekday &&
      b.start < w.period[1] && w.period[0] + ':00.000000' < b.end);
    if (!fits || cleaning) issue(b.verifying ? 'PAYMENT_VERIFICATION' : 'PROTECTED_OCCUPANCY');
  }
  return issues;
}

function nextDay(date) {
  return new Date(Date.parse(date) + 86400000).toISOString().slice(0,10);
}

// Moving an amendment past an intervening change to the same field would
// change intent. Never suggest that as a silent fix.
function overlaps(a,b) {
  return Object.keys(a).some(key => Object.hasOwn(b,key) && (
    typeof a[key] !== 'object' || a[key] === null ||
    Object.keys(a[key]).some(id => Object.hasOwn(b[key],id))));
}

function impact(rows, event, commitments) {
  const decision = { at:event.recorded, version:event.version };
  const evaluate = proposal => conflicts(timeline([...rows,proposal], decision), commitments, decision.at);
  const issues = evaluate(event);
  const date = localDate(event.activation);
  if (!issues.length) return { issues, earliestSafeDate:date };
  const original = rows.find(r => r.id === event.previous);
  if (event.type === 'CANCEL' || event.changes.exceptions || original?.changes.exceptions || event.activation === event.recorded ||
      issues.some(i => i.code === 'UNRESOLVED_COMMITMENT')) return { issues, earliestSafeDate:null };

  const heads = new Map(rows.map(r => [r.change,r]));
  const candidates = new Set(commitments.filter(b => b.date >= date).map(b => nextDay(b.date)));
  for (const r of heads.values()) {
    if (r.activation > event.activation) candidates.add(nextDay(localDate(r.activation)));
  }
  for (const candidate of [...candidates].sort()) {
    const activation = midnight(candidate);
    if ([...heads.values()].some(r => r.change !== event.change && r.activation > event.activation &&
        r.activation < activation && overlaps(r.changes,event.changes))) break;
    try {
      if (!evaluate({ ...event, activation }).length) return { issues, earliestSafeDate:candidate };
    } catch (error) {
      if (!error.code) throw error;
      // Moving across another change can create an invalid intermediate state.
    }
  }
  return { issues, earliestSafeDate:null };
}

module.exports = { impact, conflicts };
