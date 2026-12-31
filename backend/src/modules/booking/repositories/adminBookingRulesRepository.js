'use strict';

const { check } = require('../services/bookingConfigurationResolver');

async function actorFor(client, principal) {
  const {rows} = await client.query(`SELECT u.id, u.name FROM public.users u
    JOIN public.staff_profiles sp ON sp.user_id=u.id JOIN public.roles r ON r.id=sp.role_id
    WHERE u.id=$1 AND u.user_type='STAFF' AND u.account_status='ACTIVE'
      AND u.deleted_at IS NULL AND r.name=$2 AND r.name IN ('ADMIN','SUPER_ADMIN')`,[principal.userId,principal.role]);
  check(rows.length === 1 && rows[0].name?.trim(),'ADMIN_REQUIRED');
  return {userId:rows[0].id,displayName:rows[0].name,role:principal.role};
}

async function namesFor(client, events) {
  const {rows} = await client.query(`SELECT id,actor_display_name FROM public.booking_configuration_revisions
    WHERE id=ANY($1::uuid[])`,[events.map(e=>e.id)]);
  return new Map(rows.map(row=>[row.id,row.actor_display_name]));
}

module.exports = { actorFor, namesFor };
