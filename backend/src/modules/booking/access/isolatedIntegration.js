'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const repository = require('./accessRepository');
const scope = new AsyncLocalStorage();
const numericFixture = new AsyncLocalStorage();

// Only the local, verified test transaction can opt into the formatting boundary case.
async function leadingZeroFixture(client, work) {
  const port = scope.getStore();
  if (port !== 16597) throw Error('INVALID_FIXTURE');
  await verify(client, port, 'fitpod_booking_v4');
  return numericFixture.run(client, work);
}

function groupPasscode(client) {
  const { randomInt } = require('node:crypto');
  if (client && numericFixture.getStore() === client && scope.getStore() === 16597) {
    check(16597);
    return String(randomInt(100000)).padStart(6, '0');
  }
  return String(randomInt(100000, 1000000));
}

function check(port) {
  if (process.env.NODE_ENV !== 'test' || process.env.FITPOD_ACCESS_MOCK_ENABLED !== 'true' ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw Error('ISOLATED_ACCESS_DISABLED');
}

// Explicit fixture scope only. No request, startup flag or environment file can enable hooks alone.
function isolated(port, fn) {
  check(port);
  return scope.run(port, fn);
}

async function verify(client, port, role) {
  check(port);
  const config = client.connectionParameters;
  if (config.host !== '127.0.0.1' || config.port !== port || config.user !== role ||
      config.database !== 'postgres') throw Error('INVALID_ACCESS_TARGET');
  const result = await client.query(`SELECT 1 FROM pg_roles WHERE rolname=current_user
    AND current_user=session_user AND current_user=$1 AND NOT rolsuper AND NOT rolcreaterole
    AND NOT rolbypassrls AND current_database()='postgres' AND inet_server_addr()='127.0.0.1'
    AND inet_server_port()=$2 AND current_setting('neon.branch_id',true) IS NULL
    AND (SELECT rolname FROM pg_roles WHERE oid=(SELECT datdba FROM pg_database
      WHERE datname=current_database()))='fitpod_fixture'
    AND to_regnamespace('fitpod_access') IS NOT NULL`, [role, port]);
  if (!result.rowCount) throw Error('INVALID_ACCESS_IDENTITY');
}

async function apply(client, id, provision) {
  const port = scope.getStore();
  if (port === undefined) return;
  await verify(client, port, 'fitpod_booking_v4');
  if (!provision) return repository.cancel(client, id);
  const funded = await client.query(`SELECT 1 FROM bookings b WHERE b.id=$1
    AND b.total_amount=(SELECT sum(amount) FROM payments WHERE booking_id=b.id
      AND payment_type='BOOKING' AND status='SUCCESS' AND paid_at IS NOT NULL)
    AND EXISTS (SELECT FROM payments WHERE booking_id=b.id AND payment_type='BOOKING'
      AND status='SUCCESS' AND paid_at=transaction_timestamp())`, [id]);
  if (!funded.rowCount) throw Error('ACCESS_FUNDING_UNVERIFIED');
  return repository.enqueue(client, id);
}

async function accessQuery(pool, sql, args) {
  const port = scope.getStore();
  if (port === undefined) return pool.query(sql(false),args);
  const client = await pool.connect();
  try {
    await verify(client,port,'fitpod_booking_v4');
    return await client.query(sql(true),args);
  } finally { client.release(); }
}

module.exports = { isolated, verify, check, accessQuery, leadingZeroFixture, groupPasscode, confirmed: (tx,id) => apply(tx,id,true),
  cancelled: (tx,id) => apply(tx,id,false) };
