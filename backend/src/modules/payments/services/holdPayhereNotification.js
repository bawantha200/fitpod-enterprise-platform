const pool = require('../../../shared/db/db');
const { verifyNotification } = require('./payhereService');
const { sendFinancialMaintenance } = require('../../../shared/http/financialMaintenance');

async function holdPayhereNotification(body, res, paymentTypes) {
  if (!verifyNotification(body)) return res.status(400).send('Invalid signature');
  const { rows } = await pool.query(`SELECT amount FROM public.payments
    WHERE merchant_order_id = $1 AND payment_gateway = 'PAYHERE' AND payment_type = ANY($2::text[])
    LIMIT 2`, [body.order_id, paymentTypes]);
  if (!rows.length) return res.status(404).send('Unknown order');
  if (rows.length !== 1) return sendFinancialMaintenance(res);
  const amount = Number(body.payhere_amount);
  if (!Number.isFinite(amount) || amount !== Number(rows[0].amount) || body.payhere_currency !== 'LKR') {
    return res.status(400).send('Amount mismatch');
  }
  const file = process.env.FITPOD_SANDBOX_RECEIPT_DB;
  if (process.env.PAYHERE_SANDBOX !== 'true' || !file || !require('node:path').isAbsolute(file)) {
    return sendFinancialMaintenance(res);
  }
  try {
    // Only retain reconciliation fields. payment_id is not covered by the signature.
    const fields = ['merchant_id', 'order_id', 'payhere_amount', 'payhere_currency',
      'status_code', 'md5sig', 'payment_id'];
    if (fields.some(key => typeof body[key] !== 'string' &&
      !(key === 'payment_id' && body[key] === undefined))) return sendFinancialMaintenance(res);
    const receipt = JSON.stringify(Object.fromEntries(fields.map(key => [key, body[key]])));
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(file);
    try {
      db.exec(`PRAGMA synchronous=EXTRA;
        CREATE TABLE IF NOT EXISTS sandbox_receipts (
          id INTEGER PRIMARY KEY, received_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          payload TEXT NOT NULL UNIQUE
        )`);
      db.prepare('INSERT INTO sandbox_receipts(payload) VALUES (?) ON CONFLICT(payload) DO NOTHING').run(receipt);
    } finally {
      db.close();
    }
  } catch {
    console.error('Sandbox callback persistence failed. Check receipt storage.');
    return sendFinancialMaintenance(res);
  }
  return res.set('Cache-Control', 'no-store').status(200).send('Received');
}

module.exports = { holdPayhereNotification };
