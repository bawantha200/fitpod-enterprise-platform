'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const cluster = require('../scripts/access-demo/cluster.cjs');

test('isolated PG18 refuses foreign identity, recovers a dead PID and preserves data', {
  skip: process.platform !== 'win32' || !pgBin || !pgBin.replaceAll('\\','/').endsWith('/18/bin')
}, async t => {
  const pool = await startFixtureDatabase(t, { initialize: async db => {
    await db.query('CREATE TABLE sentinel AS SELECT 97 AS value');
  } });
  const client = await pool.connect();
  const {rows:[info]} = await client.query("SELECT current_setting('data_directory') dir,inet_server_port() port");
  client.release(true);
  const dir = fs.realpathSync(info.dir);
  const file = path.join(dir, 'postmaster.pid');
  const original = fs.readFileSync(file, 'utf8');
  fs.appendFileSync(path.join(dir,'postgresql.conf'),
    "\ncluster_name='test097'\nlisten_addresses='127.0.0.1'\nport=" + info.port + "\n");
  const options = { dir, port: info.port, marker: 'test097', verify: async started => {
    const c = await pool.connect();
    try {
      const {rows:[row]} = await c.query('SELECT value,abs(extract(epoch FROM pg_postmaster_start_time())-$1::numeric)<5 ok FROM sentinel',[started]);
      assert.deepEqual(row, {value:97, ok:true});
    } finally { c.release(true); }
  }};
  await assert.rejects(cluster({...options, marker:'wrong'}), {code:'CLUSTER_CONFIG_MISMATCH'});
  await cluster({...options, stop:true});
  assert.throws(() => process.kill(Number(original.split('\n')[0]), 0), {code:'ESRCH'});
  fs.writeFileSync(file, original, {flag:'wx'});
  await cluster(options);
  await cluster(options);
  const backups = fs.readdirSync(dir).filter(name=>name.startsWith('postmaster.pid.stale-'));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, backups[0]),'utf8'), original);
});
