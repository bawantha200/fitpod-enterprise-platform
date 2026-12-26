const { financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');

const workflowTables = {
  group_booking_workflows: ['booking_id', 'invitation_expires_at', 'confirmation_expires_at', 'phase', 'original_total', 'confirmed_by',
    'protocol_version', 'round_number', 'request_key', 'request_fingerprint', 'ready_at', 'single_deadline'],
  group_booking_participant_terms: ['participant_id', 'original_share', 'removed_reason'],
  group_booking_eligibility_limits: ['customer_id', 'window_started_at', 'attempts'],
  group_booking_round_authorizations: ['participant_id', 'round_number', 'amount_cents', 'authorized_at'],
  group_booking_events: ['id', 'booking_id', 'round_number', 'event_type', 'recipient_id', 'subject_id', 'payload'],
  group_booking_round_two_requests: ['participant_id', 'amount_cents', 'wallet_eligible_at_open', 'created_at'],
};

const requiredUniqueKeys = {
  group_booking_workflows: [['booking_id'], ['request_key']],
  group_booking_participant_terms: [['participant_id']],
  group_booking_eligibility_limits: [['customer_id']],
  group_booking_round_authorizations: [['participant_id', 'round_number']],
  group_booking_events: [['booking_id', 'round_number', 'event_type', 'recipient_id', 'subject_id']],
  group_booking_round_two_requests: [['participant_id']],
  booking_participants: [['booking_id', 'customer_id']],
  wallets: [['customer_id']],
  payments: [['merchant_order_id']],
  booking_passcodes: [['booking_id']],
};

async function inspectGroupBookingSchema(db) {
  const names = Object.keys(requiredUniqueKeys);
  const { rows } = await db.query(`SELECT c.relname AS table_name,
    ARRAY(SELECT a.attname::text FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped) AS columns,
    ARRAY(SELECT i.relname::text FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid
      WHERE x.indrelid = c.oid AND x.indisvalid) AS indexes,
    ARRAY(SELECT array_to_string(ARRAY(SELECT a.attname FROM unnest(x.indkey) WITH ORDINALITY k(attnum, position)
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum WHERE k.position <= x.indnkeyatts ORDER BY k.position), ',')
      FROM pg_index x WHERE x.indrelid = c.oid AND x.indisunique AND x.indisvalid AND x.indpred IS NULL) AS unique_keys,
    ARRAY(SELECT k.contype::text || ':' || pg_get_constraintdef(k.oid) FROM pg_constraint k
      WHERE k.conrelid = c.oid AND k.convalidated) AS constraints
    FROM pg_class c WHERE c.oid = to_regclass(c.relname) AND c.relkind IN ('r', 'p') AND c.relname = ANY($1::text[])`, [names]);
  const tables = new Map(rows.map((row) => [row.table_name, row]));
  const missing = [];
  for (const [table, keys] of Object.entries(requiredUniqueKeys)) {
    const actual = tables.get(table);
    if (!actual) { missing.push(table); continue; }
    for (const column of workflowTables[table] || (table === 'booking_participants' ? ['accepted_at'] : [])) {
      if (!actual.columns.includes(column)) missing.push(`${table}.${column}`);
    }
    for (const key of keys) {
      if (!actual.unique_keys.includes(key.join(','))) missing.push(`${table} unique (${key.join(', ')})`);
    }
    if (workflowTables[table] && !actual.constraints.some((constraint) => constraint.startsWith('f:'))) missing.push(`${table} foreign key`);
    if (workflowTables[table] && !actual.constraints.some((constraint) => constraint.startsWith('c:'))) missing.push(`${table} check constraint`);
  }
  const queues = tables.get('group_booking_workflows');
  for (const name of ['group_booking_workflow_invitation_due', 'group_booking_workflow_review_due', 'group_booking_ready_queue']) {
    if (queues && !queues.indexes.includes(name)) missing.push(name);
  }
  return { ready: missing.length === 0, missing };
}

function readSwitch(env, name) {
  const setting = env[name] ?? 'false';
  if (!['false', 'true'].includes(setting)) throw new Error(`${name} must be true or false.`);
  return setting === 'true';
}

async function prepareGroupBookingRuntime(db, env = process.env) {
  if (financialMaintenanceEnabled(env)) {
    const schema = await inspectGroupBookingSchema(db);
    return { schema, creationEnabled: false, executor: null };
  }
  const creationEnabled = readSwitch(env, 'GROUP_BOOKING_CREATION_ENABLED');
  const settlementEnabled = readSwitch(env, 'GROUP_BOOKING_SETTLEMENT_ENABLED');
  if (creationEnabled && !settlementEnabled) throw new Error('Group Booking creation requires settlement to be enabled.');
  const schema = await inspectGroupBookingSchema(db);
  if (!settlementEnabled) return { schema, creationEnabled: false, executor: null };
  if (!schema.ready) throw new Error(`Group Booking schema is incomplete: ${schema.missing.join(', ')}`);
  const branchId = env.DATABASE_NEON_BRANCH_ID;
  if (!env.ACCESS_PASSCODE_ENCRYPTION_KEY && !env.JWT_SECRET) throw new Error('Access-pass encryption is required for Group Booking.');
  const client = await db.connect();
  try {
    if (!client.connection?.stream?.authorized) throw new Error('Group Booking requires certificate-verified database TLS.');
    const { rows: [identity] } = await client.query("SELECT current_setting('neon.branch_id', true) AS branch_id");
    if (!branchId || identity.branch_id !== branchId) throw new Error('The configured Group Booking branch does not match the connected database.');
  } finally { client.release(); }
  return { schema, creationEnabled, executor: db };
}

module.exports = { inspectGroupBookingSchema, prepareGroupBookingRuntime };
