// Loaded only by the disposable --local-development child process.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const childProcess = require('node:child_process');
const { Pool } = require('pg');

const fixture = JSON.parse(process.env.FITPOD_STARTUP_FIXTURE);
assert.equal(fixture.database.host, '127.0.0.1');
assert.equal(fixture.database.database, 'postgres');
assert.equal(fixture.database.user, 'fitpod_fixture');
const pool = new Pool({ ...fixture.database, ssl: false });
require.cache[require.resolve('../../src/shared/db/db')] = { exports: pool };

const shared = require('../../src/config/sharedStaffPortal');
const mount = shared.mountSharedStaffPortal;
shared.mountSharedStaffPortal = (app, env) => mount(app, env, () => {
  async function connect() {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE fitpod_staff_runtime');
    } catch (error) {
      client.release(true);
      throw error;
    }
    return {
      // Simulate only the Neon transport identity. Grants, schema hashes and
      // activation flags are checked by the real gate against the fixture.
      connection: { stream: { authorized: true } },
      query(sql, params) {
        if (sql.startsWith('SELECT current_database() AS database,current_setting(')) {
          sql = sql.replace('current_database() AS database', "'fitpod_db'::text AS database")
            .replace("current_setting('neon.branch_id',true)", "'br-green-sunset-ao1gag58'::text");
        }
        return client.query(sql, params);
      },
      release() {
        void client.query('RESET ROLE').then(() => client.release(), () => client.release(true));
      },
    };
  }
  return { connect, async query(sql, params) {
    const client = await connect();
    try { return await client.query(sql, params); }
    finally { client.release(); }
  } };
});

const spawnSync = childProcess.spawnSync;
childProcess.spawnSync = (file, args, options) => {
  if (args.includes('-NonInteractive') && options.env?.FITPOD_CREDENTIAL_HELPER?.endsWith('staff-operator-credential.ps1')) {
    const script = readFileSync(require.resolve('../../scripts/apply-auth-migrations.cjs'), 'utf8');
    const endpoint = script.match(/const productionPooler = '([^']+)'/)[1];
    // This synthetic value is used only by the endpoint check. The injected
    // pool above routes every query to authenticated, loopback PostgreSQL.
    return { status: 0, stdout: 'postgresql://fitpod_fixture:fixture@' + endpoint + '/fitpod_db' };
  }
  return spawnSync(file, args, options);
};
