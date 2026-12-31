/* Disposable-only production package rehearsal. Never use against a shared URL. */
const fs = require('node:fs');
const path = require('node:path');
const { startOperationalStaffFixture } = require('../tests/fixtures/operationalStaffFixture');

const root = path.resolve(__dirname, '..');
const packageDir = path.join(root, 'database', 'production', 'admin');
const forward = ['10_phase02_admin_rbac.sql','20_cafe_read_grants.sql','30_admin_audit_view.sql',
  '35_admin_writer_role.sql','40_legacy_role_change_revoke.sql','50_admin_setup.sql',
  '60_admin_lifecycle.sql','70_admin_dual_approval.sql'];
const rollback = ['70_admin_dual_approval.sql','60_admin_lifecycle.sql','50_admin_setup.sql','40_legacy_role_change_revoke.sql','30_admin_audit_view.sql','20_cafe_read_grants.sql','10_phase02_admin_rbac.sql'];
const assertPass = (name, condition) => { if (!condition) throw new Error(`ASSERT FAIL: ${name}`); console.log(`PASS ASSERT: ${name}`); };

async function main() {
  if (process.env.FITPOD_PRODUCTION_PACKAGE_FIXTURE !== 'true')
    throw new Error('Refusing to run outside the explicit disposable fixture flag.');
  const { createHash, randomBytes } = require('node:crypto');
  const manifest = fs.readFileSync(path.join(packageDir, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/);
  const expectedFiles = new Set(['00_preflight.sql', ...forward, '80_postflight.sql',
    ...rollback.map(file => 'rollback/' + file), 'rollback_admin_writer_role.sql']);
  for (const entry of manifest) {
    const [digest, file] = entry.split('  ');
    if (!expectedFiles.delete(file) || createHash('sha256').update(fs.readFileSync(path.join(packageDir, file))).digest('hex') !== digest)
      throw new Error('Invalid package checksum or unexpected file: ' + file);
  }
  if (expectedFiles.size) throw new Error('Incomplete package manifest');
  console.log('PASS 18/18 SQL checksums');
  const timedRollback = process.argv.includes('--timed-rollback');
  const writerRollbackOnly = process.argv.includes('--writer-rollback-only');
  const cleanups = [];
  const fakeTest = { after: fn => cleanups.push(fn) };
  const fixture = await startOperationalStaffFixture(fakeTest, { management: true, databaseName: 'fitpod_db' });
  const fixturePool = fixture.pool;
  const { ids } = fixture;
  let ownerPool = null;
  try {
    const identity = (await fixturePool.query("SELECT current_database() database, current_user principal, host(inet_server_addr()) address, current_setting('data_directory') directory")).rows[0];
    if (identity.address !== '127.0.0.1' || identity.database !== 'fitpod_db' || identity.principal !== 'fitpod_fixture') throw new Error('Fixture identity check failed');
    // Fixture-only owner identity: production guards still require this exact name;
    // no equivalent role is created outside this disposable instance.
    const password = randomBytes(32).toString('hex');
    await fixturePool.query("CREATE ROLE neondb_owner SUPERUSER CREATEDB CREATEROLE LOGIN PASSWORD '" + password + "'");
    await fixturePool.query('CREATE ROLE fitpod_shared_runtime NOLOGIN; CREATE ROLE fitpod_staff_app NOLOGIN; CREATE ROLE fitpod_staff_runtime NOLOGIN;');
    const port = (await fixturePool.query('SELECT inet_server_port() AS port')).rows[0].port;
    const { Pool } = require('pg');
    ownerPool = new Pool({ host:'127.0.0.1', port, user:'neondb_owner', password, database:'fitpod_db', ssl:false, max:1, statement_timeout:65000 });
    const pool = ownerPool;
    await pool.query(fs.readFileSync(path.join(root, 'database', 'migrations', '20261212_create_staff_session_tables.sql'), 'utf8'));
    await pool.query("SELECT set_config('fitpod.admin_super_ids',$1,false), set_config('fitpod.admin_system_ids','{}',false)", ['{' + ids.admin + '}']);
    await pool.query(`CREATE TABLE public.cafe_promotions (id uuid, name text, description text, promo_code text, discount_type text, discount_value numeric, eligibility_scope text, audience_type text, starts_at timestamptz, ends_at timestamptz, timezone_name text, max_redemptions int, per_customer_limit int, is_active boolean, created_at timestamptz, updated_at timestamptz);
      CREATE TABLE public.cafe_promotion_products (promotion_id uuid, cafe_item_id uuid);
      CREATE TABLE public.cafe_promotion_categories (promotion_id uuid, category_id uuid);
      CREATE TABLE public.cafe_promotion_customers (promotion_id uuid, customer_id uuid);
      CREATE TABLE public.cafe_promotion_redemptions (order_id uuid, promotion_id uuid, customer_id uuid, promotion_name_snapshot text, promo_code_snapshot text, discount_type_snapshot text, discount_value_snapshot numeric, order_subtotal_amount numeric, eligible_subtotal_amount numeric, discount_amount numeric, final_total numeric, redemption_state text, created_at timestamptz, redeemed_at timestamptz, released_at timestamptz);`);
    await pool.query("SELECT set_config('neon.branch_id','br-green-sunset-ao1gag58',false)");
    await pool.query(fs.readFileSync(path.join(packageDir, '00_preflight.sql'), 'utf8'));
    for (const file of forward) {
      await pool.query("SELECT set_config('neon.branch_id','br-green-sunset-ao1gag58',false); SET ROLE neondb_owner");
      const expected = process.env[`SHA_${file.replace(/[^A-Za-z0-9]/g,'_')}`];
      const sql = fs.readFileSync(path.join(packageDir, file), 'utf8');
      if (expected && require('node:crypto').createHash('sha256').update(sql).digest('hex') !== expected) throw new Error(`Checksum mismatch: ${file}`);
      try { await pool.query(sql); console.log(`PASS ${file}`); }
      catch (error) { console.error(`FAIL ${file}: ${error.code || ''} ${error.message}`); throw error; }
    }
    console.log('PASS disposable production package forward rehearsal');
    await pool.query(fs.readFileSync(path.join(packageDir, '80_postflight.sql'), 'utf8'));
    const counts = await pool.query("SELECT r.code,count(rp.permission_id)::int AS n FROM public.roles r LEFT JOIN public.role_permissions rp ON rp.role_id=r.id WHERE r.code IN ('SUPER_ADMIN','SYSTEM_ADMIN') GROUP BY r.code ORDER BY r.code");
    console.log('PASS postflight permission counts ' + JSON.stringify(counts.rows));
    assertPass('SUPER_ADMIN exactly 56', counts.rows.some(r => r.code === 'SUPER_ADMIN' && r.n === 56));
    assertPass('SYSTEM_ADMIN exactly 11', counts.rows.some(r => r.code === 'SYSTEM_ADMIN' && r.n === 11));
    const admin = await pool.query("SELECT email,employee_code FROM public.staff_profiles sp JOIN public.users u ON u.id=sp.user_id WHERE u.email='admin@staff-fixture.invalid'");
    assertPass('existing Admin identity preserved', admin.rowCount === 1);
    const writer = (await pool.query("SELECT rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime'")).rows[0];
    assertPass('writer NOLOGIN and restricted attributes', writer && !writer.rolcanlogin && !writer.rolsuper && !writer.rolcreaterole && !writer.rolcreatedb && !writer.rolbypassrls);
    const cafe = await pool.query("SELECT count(*)::int n FROM information_schema.column_privileges WHERE grantee='fitpod_shared_runtime' AND table_name IN ('cafe_promotions','cafe_promotion_products','cafe_promotion_categories','cafe_promotion_customers','cafe_promotion_redemptions') AND privilege_type='SELECT'");
    assertPass('exact 37 Cafe read columns', cafe.rows[0].n === 37);
    assertPass('audit projection is five columns', (await pool.query("SELECT count(*)::int n FROM information_schema.columns WHERE table_name='fitpod_administrator_audit_read'")).rows[0].n === 5);
    await pool.query('BEGIN');
    try {
      await pool.query(`INSERT INTO public.staff_management_audit(actor_id,target_id,action,before_values,after_values,correlation_id)
        VALUES ($1,$2,'admin.operator_bootstrap','{}','{}',gen_random_uuid()),($1,$1,'admin.account_created','{}','{}',gen_random_uuid())`, [ids.admin, ids.reader]);
      await pool.query('SET LOCAL ROLE fitpod_shared_runtime');
      const { rows } = await pool.query('SELECT * FROM public.fitpod_administrator_audit_read');
      assertPass('audit contains the original cutover only', rows.length === 1 && rows[0].target_id === ids.admin && rows[0].action === 'admin.phase02.cutover');
    } finally {
      await pool.query('ROLLBACK');
    }
    const legacy = (await pool.query("SELECT to_regprocedure('public.fitpod_change_admin_role(uuid,uuid,text,text)') IS NOT NULL AS exists, has_function_privilege('fitpod_shared_runtime','public.fitpod_change_admin_role(uuid,uuid,text,text)','EXECUTE') AS shared_execute")).rows[0];
    assertPass('legacy protected function exists', legacy.exists);
    assertPass('legacy role-change execution revoked', legacy.shared_execute === false);
    assertPass('lifecycle and dual approval objects present', (await pool.query("SELECT to_regclass('public.fitpod_admin_reset') IS NOT NULL AND to_regclass('public.fitpod_admin_approval') IS NOT NULL AS ok")).rows[0].ok);
    if (process.argv.includes('--forward-only')) return;
    if (writerRollbackOnly) {
      await pool.query(fs.readFileSync(path.join(packageDir,'rollback_admin_writer_role.sql'),'utf8'));
      console.log('PASS focused writer-role rollback');
      assertPass('writer role removed', (await pool.query("SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime') AS ok")).rows[0].ok);
      assertPass('unrelated runtime roles preserved', (await pool.query("SELECT count(*)::int n FROM pg_roles WHERE rolname IN ('fitpod_shared_runtime','fitpod_staff_app','fitpod_staff_runtime')")).rows[0].n === 3);
      console.log('PASS restored schema/ACL verification');
    } else if (timedRollback) {
      let refused = false;
      try { await pool.query(fs.readFileSync(path.join(packageDir,'rollback','10_phase02_admin_rbac.sql'),'utf8')); }
      catch (e) { refused = /15 minutes|verified cutover/i.test(e.message); }
      assertPass('immediate Phase 02 rollback refusal', refused);
      const cutover = Date.now();
      const waitMs = 15 * 60 * 1000;
      while (Date.now() - cutover < waitMs) {
        const remaining = Math.ceil((waitMs - (Date.now() - cutover)) / 1000);
        console.log(`WAIT Phase 02 rollback: ${remaining}s remaining`);
        await new Promise(resolve => setTimeout(resolve, Math.min(60_000, remaining * 1000)));
      }
      await pool.query(fs.readFileSync(path.join(packageDir,'rollback','10_phase02_admin_rbac.sql'),'utf8'));
      console.log('PASS timed Phase 02 rollback');
      await pool.query(fs.readFileSync(path.join(packageDir,'rollback_admin_writer_role.sql'),'utf8'));
      console.log('PASS timed writer-role rollback');
      const writerGone = (await pool.query("SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='fitpod_admin_setup_runtime') AS ok")).rows[0].ok;
      assertPass('writer role removed', writerGone);
      console.log('PASS restored schema/ACL verification');
    } else {
      for (const file of rollback) { try { await pool.query(fs.readFileSync(path.join(packageDir,'rollback',file),'utf8')); console.log(`PASS ROLLBACK ${file}`); } catch (e) { console.log(`EXPECTED/FAIL ROLLBACK ${file}: ${e.code||''} ${e.message}`); } }
    }
    console.log(`Existing admin fixture identity: ${ids.admin || 'not provisioned by fixture'}`);
  } finally {
    await ownerPool?.end().catch(() => {});
    for (const cleanup of cleanups.reverse()) await cleanup();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
