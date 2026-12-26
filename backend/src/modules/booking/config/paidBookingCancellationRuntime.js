const { financialMaintenanceEnabled } = require('../../../shared/http/financialMaintenance');

const FEATURE_ENV = 'PAID_BOOKING_CANCELLATION_ENABLED';

async function preparePaidBookingCancellationRuntime(db, env = process.env) {
  if (financialMaintenanceEnabled(env)) {
    return { mode: 'DISABLED', enabled: false, executor: null, reason: 'financial maintenance' };
  }
  const setting = env[FEATURE_ENV];
  if (setting !== undefined && !['true', 'false'].includes(setting)) {
    throw new Error(`${FEATURE_ENV} must be true or false.`);
  }
  if (setting === 'false') return { mode: 'DISABLED', enabled: false, executor: null, reason: 'disabled by configuration' };

  const client = await db.connect();
  try {
    const { rows: [schema] } = await client.query(`
      WITH refund_table AS (
        SELECT to_regclass('booking_payment_refunds')::oid AS relation_id,
          (SELECT n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE c.oid = to_regclass('booking_payment_refunds')) AS schema_name
      )
      SELECT refund_table.relation_id IS NOT NULL AS table_exists,
        EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = refund_table.relation_id
            AND conname = 'booking_payment_refunds_original_payment_id_key'
            AND contype = 'u') AS original_payment_is_unique,
        EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = refund_table.relation_id
            AND conname = 'booking_payment_refunds_wallet_transaction_id_key'
            AND contype = 'u') AS wallet_transaction_is_unique,
        EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = to_regclass('wallet_transactions')
            AND conname = 'wallet_transactions_transaction_type_check'
            AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%CREDIT%') AS wallet_credit_is_allowed,
        (SELECT count(*) = 9 FROM information_schema.columns
          WHERE table_schema = refund_table.schema_name
            AND table_name = 'booking_payment_refunds'
            AND column_name = ANY(ARRAY['id','booking_id','original_payment_id','customer_id',
              'wallet_transaction_id','amount','currency','destination','created_at'])) AS columns_ready
      FROM refund_table`);
    const ready = schema.table_exists && schema.original_payment_is_unique
      && schema.wallet_transaction_is_unique && schema.wallet_credit_is_allowed && schema.columns_ready;
    if (!ready && setting === 'true') {
      throw new Error('Paid booking cancellation is enabled, but its refund or wallet CREDIT migration is missing or incomplete.');
    }
    if (!ready) return { mode: 'DISABLED', enabled: false, executor: null, reason: 'refund or wallet CREDIT migration is missing or incomplete' };
  } finally {
    client.release();
  }

  return { mode: 'WALLET_REFUND', enabled: true, schemaReady: true, executor: db };
}

module.exports = { preparePaidBookingCancellationRuntime };
