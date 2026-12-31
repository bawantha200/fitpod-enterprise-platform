'use strict';

const policy = require('../config/bookingRulesPolicy');
const { coordinated, commitments } = require('../repositories/bookingConfigurationRepository');
const { check, midnight, localDate } = require('./bookingConfigurationResolver');
const { impact } = require('./bookingRulesImpactService');
const { isDeepStrictEqual } = require('node:util');

function proposal(command, decision) {
  const { id, change, previous = null, type, effectiveDate, changes } = command;
  check(['PUBLISH','REPLACE','CANCEL'].includes(type), 'UNKNOWN_OPERATION');
  if (type === 'CANCEL') check(effectiveDate === undefined);
  if (effectiveDate !== undefined) check(effectiveDate > localDate(decision.at), 'FUTURE_ONLY');
  return { id, change, previous, type, changes, schema:1, recorded:decision.at,
    activation:effectiveDate === undefined ? decision.at : midnight(effectiveDate),
    version:String(BigInt(decision.version)+1n) };
}

function retryMatches(row, command, actor) {
  return row.actor === actor.userId && row.change === command.change && row.type === command.type &&
    row.previous === (command.previous ?? null) && isDeepStrictEqual(row.changes, command.changes) &&
    row.activation === (command.effectiveDate === undefined ? row.recorded : midnight(command.effectiveDate));
}

// Dedicated checked-out client. Actor comes only from the trusted service boundary.
// The production gate is checked before any transaction or database access.
async function publish(client, command, actor) {
  check(policy.publicationEnabled, 'PUBLICATION_DISABLED');
  check(actor?.role === 'ADMIN' && actor.userId && actor.displayName, 'ADMIN_REQUIRED');
  return coordinated(client,true,async ({rows,decision}) => {
    const existing = rows.find(r => r.id === command.id);
    if (existing) {
      check(retryMatches(existing,command,actor), 'RETRY_MISMATCH');
      return { version:existing.version, replay:true };
    }
    check(command.expectedVersion === decision.version,'STALE_REVISION');
    const event = proposal(command,decision);
    const report = impact(rows,event,await commitments(client,decision.at));
    if (report.issues.length) throw Object.assign(new Error('Protected reservations'), {
      code:'BOOKING_CONFLICT', report
    });
    await client.query(`INSERT INTO public.booking_configuration_revisions
      (id,change_id,revision_number,event_type,previous_revision_id,recorded_at,activates_at,
       changes,created_by,actor_display_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [event.id,event.change,event.version,event.type,event.previous,event.recorded,event.activation,
      event.changes,actor.userId,actor.displayName]);
    const update = await client.query(`UPDATE public.booking_settings SET configuration_version=$1
      WHERE id=1 AND configuration_version=$2`,[event.version,decision.version]);
    check(update.rowCount === 1,'STALE_REVISION');
    return { version:event.version, replay:false };
  });
}

async function preview(client, command) {
  return coordinated(client,false,async ({rows,decision}) => {
    check(command.expectedVersion === decision.version,'STALE_REVISION');
    return impact(rows,proposal(command,decision),await commitments(client,decision.at));
  });
}

module.exports = { publish, preview };
