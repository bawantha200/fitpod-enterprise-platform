const pool = require('../../../shared/db/db');

const SELECT_COLUMNS = `id, rule_name,
  CASE WHEN start_time IS NULL THEN NULL ELSE to_char(start_time, 'HH24:MI') END AS start_time,
  CASE WHEN end_time IS NULL THEN NULL ELSE to_char(end_time, 'HH24:MI') END AS end_time,
  price_per_hour::text AS price_per_hour, is_default, is_active, applicable_days,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at`;

const MUTATION_LOCK_NAMESPACE = 1246573901;
const MUTATION_LOCK_KEY = 80192;
const fieldColumns = {
  rule_name: 'rule_name',
  start_time: 'start_time',
  end_time: 'end_time',
  price_per_hour: 'price_per_hour',
  applicable_days: 'applicable_days',
};

const createAdminBookingPricingRepository = (executor = pool) => ({
  async listPricingRules(podId = null) {
    const result = await executor.query(
      podId == null
        ? `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules ORDER BY is_default DESC, created_at ASC, id ASC`
        : `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules WHERE pod_id = $1::uuid ORDER BY is_default DESC, created_at ASC, id ASC`,
      podId == null ? undefined : [podId]
    );
    return result.rows;
  },

  async getPricingRuleById(id, podId = null) {
    const result = await executor.query(
      podId == null
        ? `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules WHERE id = $1 LIMIT 1`
        : `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules WHERE id = $1 AND pod_id = $2::uuid LIMIT 1`,
      podId == null ? [id] : [id, podId]
    );
    return result.rows[0] || null;
  },

  async getPricingRulesForUpdate(podId = null) {
    const result = await executor.query(
      podId == null
        ? `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules ORDER BY id ASC FOR UPDATE`
        : `SELECT ${SELECT_COLUMNS} FROM booking_pricing_rules WHERE pod_id = $1::uuid ORDER BY id ASC FOR UPDATE`,
      podId == null ? undefined : [podId]
    );
    return result.rows;
  },

  async createPricingRule(fields) {
    if (fields.pod_id == null) {
      const result = await executor.query(
        `INSERT INTO booking_pricing_rules
           (rule_name, start_time, end_time, price_per_hour, is_default, is_active,
            applicable_days, created_at, updated_at)
         VALUES ($1, $2::time, $3::time, $4::numeric(10,2), FALSE, TRUE, $5::smallint[],
                 clock_timestamp(), clock_timestamp())
         RETURNING ${SELECT_COLUMNS}`,
        [fields.rule_name, fields.start_time, fields.end_time, fields.price_per_hour, fields.applicable_days]
      );
      return result.rows[0] || null;
    }
    const result = await executor.query(
      `INSERT INTO booking_pricing_rules
         (rule_name, start_time, end_time, price_per_hour, is_default, is_active,
          applicable_days, created_at, updated_at, pod_id)
       VALUES ($1, $2::time, $3::time, $4::numeric(10,2), FALSE, TRUE, $5::smallint[],
               clock_timestamp(), clock_timestamp(), $6::uuid)
       RETURNING ${SELECT_COLUMNS}`,
      [fields.rule_name, fields.start_time, fields.end_time, fields.price_per_hour, fields.applicable_days, fields.pod_id || null]
    );
    return result.rows[0] || null;
  },

  async updatePricingRule(id, fields, expectedUpdatedAt, podId = null) {
    const values = [];
    const assignments = Object.entries(fields).map(([field, value]) => {
      const column = fieldColumns[field];
      if (!column) throw new Error('Unsupported pricing update field.');
      values.push(value);
      const placeholder = `$${values.length}`;
      return `${column} = ${field === 'start_time' || field === 'end_time' ? `${placeholder}::time` : field === 'price_per_hour' ? `${placeholder}::numeric(10,2)` : field === 'applicable_days' ? `${placeholder}::smallint[]` : placeholder}`;
    });
    assignments.push("updated_at = GREATEST(clock_timestamp(), updated_at + INTERVAL '1 microsecond')");
    values.push(expectedUpdatedAt, id);
    if (podId != null) values.push(podId);
    const idPlaceholder = values.length - (podId == null ? 0 : 1);
    const timePlaceholder = idPlaceholder - 1;
    const result = await executor.query(
      `UPDATE booking_pricing_rules SET ${assignments.join(', ')}
        WHERE id = $${idPlaceholder} AND updated_at = $${timePlaceholder}::timestamptz
        ${podId == null ? '' : `AND pod_id = $${values.length}::uuid`}
        RETURNING ${SELECT_COLUMNS}`,
      values
    );
    return result.rows[0] || null;
  },

  async setPricingRuleActive(id, isActive, expectedUpdatedAt, podId = null) {
    const scope = podId == null ? '' : ' AND pod_id = $4::uuid';
    const result = await executor.query(
      `UPDATE booking_pricing_rules SET is_active = $1,
              updated_at = GREATEST(clock_timestamp(), updated_at + INTERVAL '1 microsecond')
        WHERE id = $2 AND updated_at = $3::timestamptz${scope}
        RETURNING ${SELECT_COLUMNS}`,
      podId == null ? [isActive, id, expectedUpdatedAt] : [isActive, id, expectedUpdatedAt, podId]
    );
    return result.rows[0] || null;
  },
});

const createAdminBookingPricingUnitOfWork = (client) => createAdminBookingPricingRepository(client);

const createAdminBookingPricingTransactionRunner = (databasePool = pool) => async (work) => {
  const client = await databasePool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;
    // All booking_pricing_rules writers, including future tools or jobs, must
    // acquire this same lock before validation. Advisory locks do not stop
    // noncooperating writers; row locks here protect the rows already present.
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [MUTATION_LOCK_NAMESPACE, MUTATION_LOCK_KEY]);
    const result = await work(createAdminBookingPricingUnitOfWork(client));
    await client.query('COMMIT');
    inTransaction = false;
    return result;
  } catch (error) {
    if (inTransaction) {
      try { await client.query('ROLLBACK'); } catch { /* retain the original failure */ }
    }
    throw error;
  } finally {
    client.release();
  }
};

const defaultRepository = createAdminBookingPricingRepository();
module.exports = {
  ...defaultRepository,
  createAdminBookingPricingRepository,
  createAdminBookingPricingTransactionRunner,
  MUTATION_LOCK_NAMESPACE,
  MUTATION_LOCK_KEY,
};
