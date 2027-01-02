'use strict';

// Only a read-only observer. No path from this file applies SQL migrations or enables writers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isolate, requireBoundTls } = require('./fixtures/bookingNeonTransport');
const { createHash } = require('node:crypto');
const { Client } = require('pg');
const { readDatabaseUrls } = require('./testDatabaseSafety');
const { inspect, migrations, requireObserver, read, inventory, inventoryTables } = require('./fixtures/bookingMigrationEvidence');

const branch = 'br-dark-waterfall-aos7ndjd';
const endpoint = 'ep-damp-dawn-ao6lvqmh.c-2.ap-southeast-1.aws.neon.tech';
const database = 'fitpod_db';
const ownerScope = '08.3A-owner-read-only';
const a12Scope = '08.3B-owner-read-only';
const priorDigest = '66925aa2f775d09d746d7191b2393cc07bfb6e9a226df0dc3fb4b3fb3882a0e4';
const references = ['owner','dba','m03','execution','recovery','inventoryReview','networkIsolation',
  'restrictedAccess','legacyExceptionRemoved','temporaryKeyRemoved','groupDeadlineReview'];

function requireApproval(a, env) {
  assert.ok(env.NODE_ENV === 'test' && env.DATABASE_URL === 'postgres://127.0.0.1:1/test' &&
    env.FITPOD_LOCAL_PAUSE_JOBS === 'true' && env.FITPOD_PAYHERE_REGRESSION_NEON === '0' &&
    !env.FITPOD_M026_LEGACY_OWNER_BRANCH && !env.ACCESS_PASSCODE_ENCRYPTION_KEY &&
    !env.PGOPTIONS && env.NODE_TLS_REJECT_UNAUTHORIZED !== '0', 'Unsafe qualification environment');
  const owner = a.scope === ownerScope || a.scope === a12Scope;
  assert.ok(['legacy','additive'].includes(a.stage) && a.branch === branch && a.endpoint === endpoint &&
    a.database === database && (owner || a.scope === 'synthetic-read-only'), 'Unapproved scope');
  assert.ok(Date.parse(a.from) <= Date.now() && Date.now() < Date.parse(a.until), 'Outside approved window');
  if (owner) {
    assert.ok(a.stage === 'legacy' && a.role === 'neondb_owner' && a.branchName === 'fitpod-m026-qualification' &&
      (a.scope === a12Scope ? env.M026_PHASE_083B_READ_ONLY === branch && !env.M026_PHASE_083A_READ_ONLY &&
        a.priorDigest === priorDigest && !a.closedUtc : env.M026_PHASE_083A_READ_ONLY === branch) && a.reviewComplete === true &&
      Date.parse(a.until)-Date.parse(a.from) === 900000 && a.sharedMinutes === 5, 'Incomplete 08.3A approval');
  } else assert.ok(typeof a.role === 'string' && /^[a-z][a-z0-9_]{1,62}$/.test(a.role) &&
    !['neondb_owner','fitpod_booking_v4','fitpod_m026_it','postgres'].includes(a.role), 'Observer login required');
  const required = owner ? references.filter(k=>k!=='restrictedAccess').concat('ownerException','restoreProof') : references;
  for (const ref of required.concat(a.stage === 'additive' ? ['migrationApproval','a12Review','baselineReview'] : []))
    assert.ok(typeof a[ref] === 'string' && a[ref].trim() && !/^(pending|unknown|todo|n\/a|false)$/i.test(a[ref].trim()), 'Missing evidence: '+ref);
  assert.ok(Number.isInteger(a.sharedMinutes) && a.sharedMinutes >= 5 && a.sharedMinutes <= 30);
  if (a.stage === 'additive')
    for (const key of ['inventory','baseline']) assert.match(a[key],/^[a-f0-9]{64}$/);
}

// Any change to a reviewed legacy query requires an explicit scope review.
function ownerReader(c, until) {
  const allowed = new Set([
    '926413ce6bdb2beecd4144e6f538af11beb92f7e65b085974823e931ab35a6ba', // inventory template
    '668bf73be2e27dd1f7b923b66bfdd9c6c2cf001bb3882ccdc3ccc86ad7cddb64', // settings
    '2d63680396e49ee278635e0784080217c01d4826174e9a8ed55a19b53b4651e4', // durations
    '2c892331e0a0d4a0983bb996c5518c4c2f34bb2dacc574d7f8657ad18ff1a7a5', // hours
    '971c5b3c30a163eb0e5e2d468aeb84801ef304b1659d253a5eb9b5701d716df2', // cleaning
    '29647d03e1fe91c1283c97c20fec406b367f4615e398e0befc227cd5c84f1962', // exceptions
    'f329822b354bea1ceb90ef9a0300816b1d93f5391ed5429110a8a336ff303e78', // database time
    '1ec0cbac989955b44dd8933f18a57bfb21412383efbcca5ade842c2ddc3e4791', // partial migration check
    'ca94275097681553591ccf57e07438454af590e593c05e7d1d067177cc8f4751', // commitment counts
    '9c36d16ff40f5da5bdc7d062edb09f44868e0aa6114caa8689321bf12dca90ba', // group schema
    'f5b7614a9832fa4362f6dd88c0719c960f84f602488749f73f280d83f34f7e5c', // refund schema
    'ff505b8434c15f72c06c914c052a6d5f616e8243c7f90cee8b240f6dc3020bb6', // legacy readiness
  ]);
  const preflight = read('database/checks/booking_rules_preflight.sql');
  assert.equal(createHash('sha256').update(preflight).digest('hex'),
    'd20fa14325ab5094d652b2026e95f3587db2d74bd50f8efd815feab83efef7e0');
  const settings = new Set(['SHOW transaction_read_only','SET LOCAL search_path TO pg_catalog, public, pg_temp',
    "SET LOCAL TIME ZONE 'UTC'", "SET LOCAL DateStyle TO 'ISO, YMD'"]);
  return {query(text,values) {
    assert.ok(Date.now() < Date.parse(until),'Window closed');
    assert.equal(typeof text,'string');
    const template = text.replace(/FROM public\.([a-z_]+) r\) d$/, (_, table) => {
      assert.ok(inventoryTables.includes(table),'Outside inventory scope');
      return 'FROM public.${table} r) d';
    });
    assert.ok(settings.has(text) || text===preflight ||
      allowed.has(createHash('sha256').update(template).digest('hex')), 'Outside preflight scope');
    return c.query({text,values,queryMode:'extended'});
  }};
}

async function verifyOwnerSession(c) {
  const proof = await c.query(`SELECT
    current_setting('neon.branch_id',true)=$1 AND current_database()=$2 AS target,
    session_user='neondb_owner' AND current_user=session_user AND NOT rolsuper AS login,
    current_setting('transaction_read_only')='on' AND current_setting('transaction_isolation')='repeatable read' AS isolation,
    pg_my_temp_schema()=0 AND to_regprocedure('public.booking_version_required()') IS NULL
      AND to_regclass('public.booking_configuration_revisions') IS NULL AS legacy,
    NOT EXISTS(SELECT FROM pg_namespace WHERE nspname ~ '^group_(booking|rounds|wallet)_test_') AS clean,
    NOT EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database()
        AND pid<>pg_backend_pid() AND (backend_type='client backend' OR backend_type IS NULL)) AS exclusive,
    NOT EXISTS(SELECT FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND pid IS DISTINCT FROM pg_backend_pid()) AS unlocked
    FROM pg_roles r WHERE r.rolname=session_user`, [branch,database]);
  assert.equal(proof.rowCount,1,'Unexpected session role');
  const failed = Object.keys(proof.rows[0]).filter(key => proof.rows[0][key] !== true);
  if (failed.length===1 && failed[0]==='exclusive') {
    const {rows} = await c.query(`SELECT backend_type, state, count(*) AS connections,
      floor(extract(epoch FROM now()-min(state_change))) AS oldest_seconds
      FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()
      AND (backend_type='client backend' OR backend_type IS NULL) GROUP BY backend_type,state`);
    throw Error('Session isolation blocked: '+JSON.stringify(rows),{cause:'session-counts'});
  }
  assert.deepEqual(failed,[],'Session gates failed: '+failed.join(', '));
}

function verifyTarget(config, role) {
  const url = new URL(config.testUrl);
  assert.ok(config.expectedBranchId === branch && config.testIdentity.host === endpoint &&
    url.hostname === endpoint && (!url.port || url.port === '5432') && url.pathname === '/'+database &&
    url.username === role && url.searchParams.get('sslmode') === 'verify-full' &&
    url.searchParams.get('channel_binding') === 'require' && [...url.searchParams].length === 2,
    'Expected approved direct TLS observer endpoint');
}

async function observe(a) {
  requireApproval(a,process.env);
  migrations();
  const config = readDatabaseUrls();
  verifyTarget(config,a.role);
  const c = new Client({connectionString:config.testUrl,enableChannelBinding:true,
    application_name:'fitpod-m026-readonly',connectionTimeoutMillis:10000});
  const a12 = a.scope === a12Scope;
  const owner = a.scope === ownerScope || a12;
  const directory = path.join(process.env.LOCALAPPDATA || '', 'FitPod','m026-083a');
  let query, previous;
  if (a12) {
    previous = JSON.parse(fs.readFileSync(path.join(directory,'inventory-1798096248900.json'),'utf8'));
    assert.ok(previous.branch===branch && previous.database===database && previous.result.inventory===priorDigest &&
      createHash('sha256').update(JSON.stringify(previous.counts)).digest('hex')===priorDigest,'Invalid prior inventory');
    query = read('tests/fixtures/bookingA12.sql');
    assert.equal(createHash('sha256').update(query).digest('hex'),'fa71db8344fb23cbc965e994920bea6a59e050f75dd76b2566be2bf7eca82015');
  }
  const verifyTls = requireBoundTls(c);
  if (owner) isolate(c.connection.stream);
  try {
    await c.connect();
    verifyTls();
    requireApproval(a,process.env);
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try {
      await c.query("SET LOCAL search_path=pg_catalog,public,pg_temp");
      await c.query("SET LOCAL statement_timeout='20s'");
      await c.query("SET LOCAL lock_timeout='2s'");
      if (owner) await verifyOwnerSession(c);
      else await requireObserver(c,branch,database,a.role);
      const reader = owner ? ownerReader(c,a.until) : c;
      if (a12) {
        await reader.query("SET LOCAL TIME ZONE 'UTC'");
        await reader.query("SET LOCAL DateStyle TO 'ISO, YMD'");
      }
      let counts;
      const initial = owner && await inventory(reader,rows=>{counts=rows;});
      let result, records;
      if (a12) {
        assert.equal(initial,priorDigest,'08.3A inventory drift before inspection');
        requireApproval(a,process.env);
        records = (await c.query({text:query,queryMode:'extended'})).rows;
        result = {inventory:initial,affected:records.length,compared:inventoryTables.length};
      } else result = await inspect(reader,a.stage,a.sharedMinutes);
      if (owner) {
        assert.equal(result.inventory,initial);
        await c.query('ROLLBACK');
        await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        await c.query("SET LOCAL search_path=pg_catalog,public,pg_temp");
        await c.query("SET LOCAL statement_timeout='20s'");
        await c.query("SET LOCAL lock_timeout='2s'");
        await verifyOwnerSession(c);
        await reader.query("SET LOCAL TIME ZONE 'UTC'");
        await reader.query("SET LOCAL DateStyle TO 'ISO, YMD'");
        assert.equal(await inventory(reader),initial,'Inventory drift across snapshots');
        fs.writeFileSync(path.join(directory,(a12?'a12-':'inventory-')+Date.parse(a.from)+'.json'),
          JSON.stringify({branch,database,from:a.from,verifiedUtc:new Date().toISOString(),counts,result,records},null,2),
          {flag:'wx',mode:0o600});
      }
      if (a.stage === 'additive') {
        assert.equal(result.inventory,a.inventory,'Original projection drift');
        assert.equal(result.baseline,a.baseline,'Baseline drift');
      }
      return result;
    } finally { await c.query('ROLLBACK'); }
  } finally { await c.end(); }
}

const evidenceFile = process.env.M026_NEON_REVIEW_FILE;
if (evidenceFile) {
  test('approved Neon M02.6 read-only evidence', {timeout:120000}, async t => {
    assert.ok(path.isAbsolute(evidenceFile));
    const approval = JSON.parse(fs.readFileSync(evidenceFile,'utf8').replace(/^\uFEFF/,''));
    if (approval.scope === ownerScope || approval.scope === a12Scope) {
      const approvedPath = path.join(process.env.LOCALAPPDATA,'FitPod',
        approval.scope===a12Scope?'m026-083a/review-083b.json':'m026-083a-review.json');
      assert.equal(fs.realpathSync(evidenceFile),fs.realpathSync(approvedPath));
    }
    let result;
    try { result = await observe(approval); }
    catch (err) {
      if (err.code==='ERR_ASSERTION' || err.cause==='session-counts') throw err;
      throw Error('Observer stopped. '+(/^[0-9A-Z]{5}$/.test(err.code) ? err.code : 'Review connection, schema and evidence.'));
    }
    t.diagnostic(JSON.stringify(result));
    if (approval.scope === a12Scope) assert.equal(result.inventory,priorDigest);
    else assert.deepEqual(result.additiveBlockers,[],'A12 reconciliation required. Preserve original rows.');
  });
} else {
  test('offline only: reject incomplete or unsafe migration approvals before connecting', () => {
    const env = {NODE_ENV:'test',DATABASE_URL:'postgres://127.0.0.1:1/test',FITPOD_LOCAL_PAUSE_JOBS:'true',
      FITPOD_PAYHERE_REGRESSION_NEON:'0'};
    const a = {branch,database,endpoint,role:'fixture_reader',stage:'legacy',scope:'synthetic-read-only',
      from:new Date(Date.now()-60000),until:new Date(Date.now()+60000),sharedMinutes:5,
      ...Object.fromEntries(references.map(ref=>[ref,'offline-fixture']))};
    requireApproval(a,env);
    const owner = {...a,until:new Date(+a.from+900000),scope:ownerScope,role:'neondb_owner',branchName:'fitpod-m026-qualification',
      reviewComplete:true,ownerException:'offline-fixture',restoreProof:'offline-fixture'};
    const optIn = {...env,M026_PHASE_083A_READ_ONLY:branch};
    requireApproval(owner,optIn);
    assert.throws(()=>requireApproval(owner,env));
    for (const bad of [{stage:'additive'},{dba:null},{m03:null},{reviewComplete:false},{restoreProof:null},
      {temporaryKeyRemoved:null},{legacyExceptionRemoved:null},{until:null}])
      assert.throws(()=>requireApproval({...owner,...bad},optIn));
    const scoped = ownerReader({query:q=>q.queryMode},owner.until);
    assert.equal(scoped.query('SELECT * FROM public.booking_settings WHERE id=1'),'extended');
    for (const sql of ['COMMIT','SET ROLE x','DROP TABLE x','DELETE FROM x','GRANT SELECT ON x TO y',
      'INSERT INTO x DEFAULT VALUES','SELECT nextval(1)','SELECT * FROM public.users','SELECT 1; DELETE FROM x'])
      assert.throws(()=>scoped.query(sql));
    for (const key of references) assert.throws(()=>requireApproval({...a,[key]:null},env));
    for (const bad of [{role:'neondb_owner'},{role:'fitpod_booking_v4'},{until:'2000-01-01'},
      {stage:'additive'},{stage:'versioned'},{branch:'primary'}]) assert.throws(()=>requireApproval({...a,...bad},env));
    assert.throws(()=>requireApproval(a,{...env,FITPOD_M026_LEGACY_OWNER_BRANCH:branch}));
    const config = readDatabaseUrls({DATABASE_URL:'postgres://a:synthetic-fixture-password@ep-other.neon.tech/test?sslmode=verify-full',
      TEST_DATABASE_URL:'postgres://fixture_reader:local@'+endpoint+'/'+database+'?sslmode=verify-full&channel_binding=require',
      DATABASE_NEON_BRANCH_ID:'br-other',TEST_DATABASE_NEON_BRANCH_ID:branch});
    verifyTarget(config,a.role);
    for (const testUrl of [config.testUrl.replace('verify-full','require'),config.testUrl.replace(endpoint,'ep-other.neon.tech'),
      config.testUrl.replace(database,'other'),config.testUrl+'&host=localhost']) assert.throws(()=>verifyTarget({...config,testUrl},a.role));
  });
}
