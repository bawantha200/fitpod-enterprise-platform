'use strict';

const roles = {
  DATABASE_URL: 'fitpod_shared_runtime',
  FITPOD_BOOKING_DATABASE_URL: 'fitpod_booking_v4',
  FITPOD_BOOKING_PUBLISHER_DATABASE_URL: 'fitpod_booking_publisher',
  FITPOD_CAFE_DATABASE_URL: 'fitpod_cafe_runtime',
};

function validate(profile) {
  const { branch, host } = profile;
  if (typeof branch !== 'string' || !/^br-[a-z0-9-]+$/.test(branch) ||
      branch === 'br-green-sunset-ao1gag58' || typeof host !== 'string' ||
      !/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(host) ||
      host.includes('-pooler') || host.startsWith('ep-misty-wind-aop7ebup.')) throw Error();
  for (const [name, role] of Object.entries(roles)) {
    const raw = profile[name];
    if (typeof raw !== 'string' || /[\s\\#]/.test(raw)) throw Error();
    const m = /^postgres(?:ql)?:\/\/([a-z0-9_]+):((?:[A-Za-z0-9._~!$&'()*+,;=:-]|%[\da-fA-F]{2})+)@([a-z0-9.-]+)(?::5432)?\/fitpod_db\?(?:sslmode=verify-full&channel_binding=require|channel_binding=require&sslmode=verify-full)$/.exec(raw);
    if (!m || m[1] !== role || m[3] !== host || /[\x00-\x1f\x7f]/.test(decodeURIComponent(m[2]))) throw Error();
  }
  for (const name of ['PAYHERE_APP_ID','PAYHERE_APP_SECRET']) {
    if (typeof profile[name] !== 'string' || !profile[name] || /\s/.test(profile[name])) throw Error();
  }
}

// Preflight only. Never import the queue processor, contact PayHere or set feature flags.
async function check(profile) {
  validate(profile);
  const Client = require('../src/shared/db/boundClient');
  const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');
  let migrated = false;
  for (const [key, role] of Object.entries(roles)) {
    const db = new Client({ ...databasePoolOptions(profile[key]), enableChannelBinding: true });
    try {
      await db.connect();
      await db.query('BEGIN READ ONLY');
      const {rows:[r]} = await db.query("SELECT session_user=$1 AND current_user=session_user " +
        "AND current_database()='fitpod_db' AND current_setting('neon.branch_id',true)=$2 " +
        "AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) " +
        "AND NOT has_schema_privilege('public','CREATE') AS safe FROM pg_roles WHERE rolname=session_user",
        [role,profile.branch]);
      if (r?.safe !== true) throw Error();
      if (key === 'FITPOD_CAFE_DATABASE_URL') {
        const {rows:[gate]} = await db.query("SELECT to_regclass('public.cafe_card_refunds') IS NOT NULL AS installed, " +
          "NOT EXISTS (SELECT FROM pg_auth_members WHERE member=current_user::regrole) AND " +
          "NOT EXISTS (SELECT FROM unnest(ARRAY['public.payments','public.wallets','public.wallet_transactions']) t " +
          "WHERE has_any_column_privilege(t,'INSERT,UPDATE') OR has_table_privilege(t,'DELETE,TRUNCATE,TRIGGER')) AS safe");
        if (!gate.safe) throw Error();
        migrated = gate.installed;
        if (migrated) {
          const {rows:[acl]} = await db.query("SELECT has_table_privilege('public.cafe_card_refunds','SELECT') " +
            "AND NOT has_table_privilege('public.cafe_card_refunds','DELETE,TRUNCATE,TRIGGER') " +
            "AND count(*)=5 AND bool_and(has_column_privilege(attrelid,attnum,'INSERT')=(attname='payment_id') " +
            "AND has_column_privilege(attrelid,attnum,'UPDATE')=(attname IN ('state','checked_at','refund_number'))) AS safe " +
            "FROM pg_attribute WHERE attrelid='public.cafe_card_refunds'::regclass AND attnum>0 AND NOT attisdropped");
          if (!acl.safe) throw Error();
        }
      }
      await db.query('ROLLBACK');
    } finally { await db.end(); }
  }
  return migrated;
}

module.exports = { validate, check, roles };
