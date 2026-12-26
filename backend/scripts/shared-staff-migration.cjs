const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { databasePoolOptions } = require('../src/shared/db/databasePoolOptions');
const { attachClientErrorHandler } = require('../src/shared/db/databaseLifecycle');

const manifest = require('../database/checks/shared-staff-migration-manifest.json');
const databaseRoot = path.join(__dirname,'../database');
const productionBranch = 'br-green-sunset-ao1gag58';
const productionOwner = 'neondb_owner';
const approval = 'fitpod_db:production:staff-migration';
const endpoint = '3891e7dfddd9';
const digest = data => createHash('sha256').update(data).digest('hex');

async function executeSharedStaffFile(db, name, { target, checksum, recoveryReference } = {}) {
  const file = Object.hasOwn(manifest, name) ? manifest[name] : null;
  if (!file || checksum !== file.sha256) throw new Error('Provide the exact reviewed migration and SHA-256.');
  const bytes = await fs.readFile(path.join(databaseRoot,file.path));
  if (digest(bytes) !== checksum) throw new Error('Staff migration file checksum changed.');
  const { rows: [identity] } = await db.query("SELECT current_database() AS database,current_user AS principal,"
    + "current_setting('neon.branch_id',true) AS branch,host(inet_server_addr()) AS address,pg_is_in_recovery() AS replica");
  const tls = db.connection?.stream?.authorized === true;
  if (target === 'disposable') {
    if (identity.database !== 'postgres' || identity.principal !== 'fitpod_fixture'
        || identity.address !== '127.0.0.1' || identity.branch || identity.replica) throw new Error('Refusing non-fixture database.');
    const { rows: [storage] } = await db.query("SELECT current_setting('data_directory') AS directory");
    const resolved = await fs.realpath(storage.directory);
    const root = await fs.realpath(os.tmpdir());
    if (path.dirname(path.dirname(resolved)) !== root || !path.basename(path.dirname(resolved)).startsWith('fitpod-staff-session-test-')) {
      throw new Error('Fixture data directory does not match the disposable target.');
    }
  } else if (target !== 'production' || identity.database !== 'fitpod_db' || identity.branch !== productionBranch
      || identity.principal !== productionOwner || identity.replica || !tls || !recoveryReference) {
    throw new Error('Staff migration target identity or recovery reference is missing.');
  }
  await db.query("SELECT set_config('fitpod.shared_staff_target',$1,false),set_config('fitpod.shared_staff_sha256',$2,false),"
    + "set_config('fitpod.shared_staff_production_approval',$3,false)",[target,checksum,target === 'production' ? approval : '']);
  const start = performance.now();
  try {
    await db.query(bytes.toString('utf8'));
    return { path: file.path, sha256: checksum, durationMs: Math.round(performance.now()-start) };
  } catch (error) {
    await db.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    await db.query("RESET fitpod.shared_staff_target; RESET fitpod.shared_staff_sha256; RESET fitpod.shared_staff_production_approval").catch(()=>{});
  }
}

function productionOptions(env) {
  const recoveryReference = env.FITPOD_SHARED_RECOVERY_REFERENCE;
  if (env.FITPOD_SHARED_MIGRATION_APPROVAL !== approval || env.FITPOD_SHARED_WRITERS_FROZEN !== 'true'
    || !/^[a-zA-Z0-9:_-]{8,120}$/.test(recoveryReference ?? '')) throw new Error('Explicit approval, writer freeze and recovery evidence are required.');
  const url = new URL(env.FITPOD_SHARED_MIGRATION_DATABASE_URL);
  if (digest(url.hostname).slice(0,12) !== endpoint || url.hostname.includes('-pooler.')
    || url.pathname !== '/fitpod_db' || decodeURIComponent(url.username) !== productionOwner) throw new Error('Use the independently verified direct production endpoint.');
  return { ...databasePoolOptions(url.href), recoveryReference };
}

async function main() {
  const [operation, checksum, confirmation,...extra] = process.argv.slice(2);
  if (confirmation !== '--execute-approved-production' || extra.length || !Object.hasOwn(manifest,operation)
      || checksum !== manifest[operation].sha256) {
    throw new Error('Explicit execution switch, reviewed operation and checksum required.');
  }
  const { recoveryReference, ...options } = productionOptions(process.env);
  const db = new Client({ ...options, query_timeout: 40000 });
  attachClientErrorHandler(db, 'Staff migration');
  try {
    await db.connect();
    console.log(await executeSharedStaffFile(db,operation,{target:'production',checksum,recoveryReference}));
  } finally {
    await db.end().catch(()=>{});
  }
}

if (require.main === module) main().catch(error => {
  // PostgreSQL errors can contain data values or connection details.
  console.error('Staff migration stopped. Verify database state before any retry.',
    /^[0-9A-Z]{5}$/.test(error.code ?? '') ? 'SQLSTATE ' + error.code : '');
  process.exitCode = 1;
});

module.exports = { executeSharedStaffFile, manifest, productionOptions };
