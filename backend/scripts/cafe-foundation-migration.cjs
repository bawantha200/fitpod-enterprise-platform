'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const checksum = 'd859fb219f2ed5a7fed9816e1d9896d87ae27ba7bab4f39cfa11ecd4821c10c5';
const source = path.resolve(__dirname, '../migrations/20261222_cafe_order_foundation_shared.sql');
const parent = 'br-green-sunset-ao1gag58';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

// Called on retained session B only. The maintenance operator supplies the
// verified backup evidence and the live A/B/C drain guard, never a pool.
async function applyFoundation(gate, { branch, evidence, expected, approval, verify }) {
  const live = branch === parent;
  if (!branch || typeof verify !== 'function' || expected !== checksum ||
      approval !== (live ? 'fitpod_db:production:cafe-foundation' : 'isolated:cafe-foundation')) {
    throw new Error('Missing M04 approval or checksum.');
  }
  if (live && (evidence?.source !== parent || !evidence.verified ||
      !/^br-[a-z0-9-]+$/.test(evidence.child) || evidence.child === parent ||
      evidence.child === 'br-shy-sea-ao5shepa' ||
      evidence.reference !== 'neon:' + evidence.child + ':' + evidence.created.replace(/[^0-9TZ]/g, '') ||
      !/^[a-zA-Z0-9:_-]{8,120}$/.test(evidence.reference) || evidence.expires)) {
    throw new Error('New verified M04 recovery evidence required.');
  }
  const sql = fs.readFileSync(source);
  if (hash(sql) !== checksum) throw new Error('M04 file changed.');
  await gate.requireDrain();
  const db = gate.b.c;
  const target = await gate.b.verify();
  if (target.branch !== branch || target.replica || target.usr !== 'neondb_owner' ||
      target.db !== 'fitpod_db' || target.allowed || !db.connection.stream.authorized ||
      (live && hash(db.host).slice(0, 12) !== '3891e7dfddd9') ||
      db.host.includes('-pooler.')) throw new Error('Invalid M04 target.');

  await db.query('BEGIN');
  let committing = false;
  try {
    await db.query(`SELECT set_config('fitpod.m04_branch',$1,true),
      set_config('fitpod.m04_sha256',$2,true), set_config('fitpod.m04_recovery',$3,true)`,
      [branch, checksum, live ? evidence.reference : 'isolated:' + branch]);
    await db.query(sql.toString('utf8'));
    await verify(db);
    await gate.requireDrain();
    committing = true;
    await db.query('COMMIT');
  } catch (error) {
    if (committing) throw new Error('Uncertain M04 commit. Keep isolated and reconcile.', { cause: error });
    await db.query('ROLLBACK');
    throw error;
  }
}

module.exports = { applyFoundation, checksum };
