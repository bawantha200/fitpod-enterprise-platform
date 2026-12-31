'use strict';

const policy = require('../config/bookingRulesPolicy');
const { coordinated, commitments } = require('../repositories/bookingConfigurationRepository');
const { check, midnight, localDate, timeline, commonKeys } = require('./bookingConfigurationResolver');
const { impact, conflicts } = require('./bookingRulesImpactService');
const { getPodConfiguration } = require('../repositories/podBookingConfigurationRepository');
const { isDeepStrictEqual } = require('node:util');

function proposal(command, decision) {
  const { id, change, previous = null, type, effectiveDate, changes } = command;
  check(['PUBLISH','REPLACE','CANCEL'].includes(type), 'UNKNOWN_OPERATION');
  if (type === 'CANCEL') check(effectiveDate === undefined);
  if (effectiveDate !== undefined) check(effectiveDate > localDate(decision.at), 'FUTURE_ONLY');
  return { id, change, previous, type, changes, podId:command.podId ?? null, schema:1, recorded:decision.at,
    activation:effectiveDate === undefined ? decision.at : midnight(effectiveDate),
    version:String(BigInt(decision.version)+1n) };
}

function retryMatches(row, command, actor) {
  return row.actor === actor.userId && row.change === command.change && row.type === command.type &&
    (row.podId ?? null) === (command.podId ?? null) &&
    row.previous === (command.previous ?? null) && isDeepStrictEqual(row.changes, command.changes) &&
    row.activation === (command.effectiveDate === undefined ? row.recorded : midnight(command.effectiveDate));
}

async function assess(client, rows, decision, command) {
  check(!command.podId || decision.scoped, 'CONFIGURATION_NOT_READY');
  const event = proposal(command, decision);
  if (!decision.scoped) return { event, report:impact(rows,event,await commitments(client,decision.at)) };
  check(event.podId || Object.keys(event.changes).every(key => commonKeys.includes(key)), 'INVALID_CONFIGURATION');
  const plan = timeline([...rows,event], { at:event.recorded, version:event.version, scoped:true });
  const bookings = await commitments(client,decision.at,event.podId);
  const podIds = event.podId ? [event.podId] : [...new Set(bookings.map(row => row.podId).filter(Boolean))];
  const issues = bookings.filter(row => !row.podId).map(row => ({
    id: row.id, date: row.date, code: 'UNRESOLVED_COMMITMENT',
  }));
  for (const podId of podIds) {
    const baseline = await getPodConfiguration(client,podId);
    if (event.podId && event.type !== 'CANCEL') {
      const { rowCount } = await client.query('SELECT id FROM public.pods WHERE id=$1 AND deleted_at IS NULL',[podId]);
      check(rowCount === 1,'CHANGE_NOT_FOUND');
    }
    const scoped = plan.forPod(podId,baseline?.configuration);
    issues.push(...conflicts(scoped,bookings.filter(row => row.podId === podId),decision.at));
  }
  return { event, report:{ issues, earliestSafeDate:issues.length ? null : localDate(event.activation) } };
}

// Dedicated checked-out client. Actor comes only from the trusted service boundary.
// The verified target gate is checked before any transaction or database access.
async function publish(client, command, actor) {
  check(policy.publicationEnabled, 'PUBLICATION_DISABLED');
  if (policy.qualificationPublication) check(actor?.role === 'SUPER_ADMIN', 'ADMIN_REQUIRED');
  check(['ADMIN', 'SUPER_ADMIN'].includes(actor?.role) && actor.userId && actor.displayName, 'ADMIN_REQUIRED');
  return coordinated(client,true,async ({rows,decision}) => {
    const existing = rows.find(r => r.id === command.id);
    if (existing) {
      check(retryMatches(existing,command,actor), 'RETRY_MISMATCH');
      return { version:existing.version, replay:true };
    }
    check(command.expectedVersion === decision.version,'STALE_REVISION');
    const { event, report } = await assess(client,rows,decision,command);
    if (report.issues.length) throw Object.assign(new Error('Protected reservations'), {
      code:'BOOKING_CONFLICT', report
    });
    await client.query(`INSERT INTO public.booking_configuration_revisions
      (id,change_id,revision_number,event_type,previous_revision_id,recorded_at,activates_at,
       changes,created_by,actor_display_name${decision.scoped ? ',pod_id' : ''})
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10${decision.scoped ? ',$11' : ''})`,
    [event.id,event.change,event.version,event.type,event.previous,event.recorded,event.activation,
      event.changes,actor.userId,actor.displayName,...(decision.scoped ? [event.podId] : [])]);
    const update = await client.query(`UPDATE public.booking_settings SET configuration_version=$1
      WHERE id=1 AND configuration_version=$2`,[event.version,decision.version]);
    check(update.rowCount === 1,'STALE_REVISION');
    return { version:event.version, replay:false };
  });
}

async function preview(client, command) {
  return coordinated(client,false,async ({rows,decision}) => {
    check(command.expectedVersion === decision.version,'STALE_REVISION');
    return (await assess(client,rows,decision,command)).report;
  });
}

module.exports = { publish, preview };
