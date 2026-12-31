const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { startFixtureDatabase } = require('./staffSessionPostgres');

const load = file => fs.readFile(path.join(__dirname, file), 'utf8');
const forward = '../../database/migrations/20261217_staff_portal_isolated.sql';
const rollback = '../../database/rollbacks/20261217_staff_portal_isolated.sql';
const emails = Object.fromEntries(['reader', 'editor', 'combined', 'empty', 'inactive', 'customer', 'admin']
  .map(name => [name, name + '@staff-fixture.invalid']));

async function verifyDatabase(executor) {
  const { rows: [identity] } = await executor.query(`SELECT current_database() AS database,
    current_user AS principal, host(inet_server_addr()) AS address, current_setting('data_directory') AS directory`);
  const directory = await fs.realpath(identity.directory);
  const root = await fs.realpath(os.tmpdir());
  if (!['postgres','fitpod_db'].includes(identity.database) || identity.principal !== 'fitpod_fixture' || identity.address !== '127.0.0.1'
    || path.dirname(path.dirname(directory)) !== root || !path.basename(path.dirname(directory)).startsWith('fitpod-staff-session-test-')) {
    throw new Error('Disposable Staff Portal database identity mismatch.');
  }
}

async function guardedSql(pool, file) {
  const client = await pool.connect();
  try {
    await verifyDatabase(client);
    await client.query("SET fitpod.staff_portal_fixture TO 'verified'");
    await client.query(await load(file));
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    await client.query('RESET fitpod.staff_portal_fixture').catch(() => {});
    client.release();
  }
}

async function startOperationalStaffFixture(t, { management = false, databaseName = 'postgres' } = {}) {
  const password = randomBytes(16).toString('base64url');
  const hash = await bcrypt.hash(password, 4);
  const ids = {};
  const managementForward = '../../database/migrations/20261218_staff_management_isolated.sql';
  const managementRollback = '../../database/rollbacks/20261218_staff_management_isolated.sql';
  const pool = await startFixtureDatabase(t, { databaseName, initialize: async db => {
    await verifyDatabase(db);
    await db.query(await load('rbacLegacyIdentity.sql'));
    await db.query("INSERT INTO public.roles (name) VALUES ('ADMIN'), ('CAFE_STAFF')");
    await db.query(await load('../../database/migrations/20261216_expand_staff_rbac.sql'));
    await db.query(`CREATE TABLE public.cafe_categories (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, description text,
      is_active boolean NOT NULL DEFAULT true, sort_order int NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE public.cafe_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES public.cafe_categories(id),
      category text, name text NOT NULL, description text, selling_price numeric NOT NULL, image_url text,
      is_available boolean NOT NULL DEFAULT true, deleted_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE public.fixture_raw_materials (quantity numeric NOT NULL);
      INSERT INTO public.fixture_raw_materials VALUES (20);
      WITH category AS (INSERT INTO public.cafe_categories(name) VALUES ('Drinks') RETURNING id)
      INSERT INTO public.cafe_items (category_id,name,selling_price,image_url)
      SELECT id, 'Fixture smoothie', 550, '/images/fitpod-logo.jpg' FROM category`);
    await guardedSql(db, forward);
    await guardedSql(db, rollback);
    await guardedSql(db, forward);
    if (management) {
      await db.query(await load('../../database/migrations/20261206_create_revoked_auth_sessions.sql'));
      const { rows: [admin] } = await db.query("INSERT INTO public.users(name,email,password_hash,user_type) VALUES ('Fixture Admin',$1,$2,'STAFF') RETURNING id", [emails.admin,hash]);
      ids.admin = admin.id;
      await db.query(`WITH profile AS (INSERT INTO public.staff_profiles(user_id,role_id,employee_code)
        SELECT $1,id,'FIXTURE-admin' FROM public.roles WHERE code='ADMIN' RETURNING id,role_id)
        INSERT INTO public.staff_roles(staff_profile_id,role_id) SELECT id,role_id FROM profile`,[admin.id]);
      await guardedSql(db,managementForward);
      await guardedSql(db,managementRollback);
      await guardedSql(db,managementForward);
    } else {
      // Only the Phase 03 projection relaxes custom names without the Phase 04 DDL.
      await db.query('ALTER TABLE public.roles DROP CONSTRAINT roles_name_check');
    }
    await db.query(`
      INSERT INTO public.roles (name, code) VALUES ('Fixture reader','FIXTURE_READER'), ('Fixture editor','FIXTURE_EDITOR'),
        ('Fixture inventory','FIXTURE_INVENTORY');
      INSERT INTO public.roles (name, code, is_active, deactivated_at)
      VALUES ('Fixture inactive','FIXTURE_INACTIVE',false,now())`);
  } });
  for (const [name, email] of Object.entries(emails)) {
    if (ids[name]) continue;
    const { rows: [user] } = await pool.query(`INSERT INTO public.users (name,email,password_hash,user_type,account_status)
      VALUES ($1,$2,$3,$4,$5) RETURNING id`, [name, email, hash, name === 'customer' ? 'CUSTOMER' : 'STAFF', name === 'inactive' ? 'SUSPENDED' : 'ACTIVE']);
    ids[name] = user.id;
    if (name === 'customer') continue;
    await pool.query(`WITH profile AS (
        INSERT INTO public.staff_profiles (user_id,role_id,employee_code)
        SELECT $1,id,$2 FROM public.roles WHERE code = $3 RETURNING id,role_id
      ) INSERT INTO public.staff_roles(staff_profile_id,role_id)
        SELECT id,role_id FROM profile`, [user.id, 'FIXTURE-' + name, name === 'admin' ? 'ADMIN' : 'CAFE_STAFF']);
  }
  const permissions = [
    ['cafe.menu.read', true, true, ['FIXTURE_READER','FIXTURE_EDITOR']],
    ['cafe.categories.read', true, true, ['FIXTURE_READER','FIXTURE_EDITOR']],
    ['cafe.menu.set_availability', true, true, ['FIXTURE_EDITOR','FIXTURE_INACTIVE']],
    ['inventory.stock.read', true, true, ['FIXTURE_INVENTORY']],
    ['inventory.movements.read', true, true, ['FIXTURE_INVENTORY']],
    ['inventory.recipes.read', true, false, ['FIXTURE_INVENTORY']],
    ['admin.cafe_menu.update', false, true, management ? ['ADMIN'] : ['FIXTURE_EDITOR','ADMIN']],
  ];
  for (const [code, assignable, active, roles] of permissions) {
    await pool.query(`WITH permission AS (
      INSERT INTO public.permissions (code,module,display_name,description,is_operationally_assignable,is_active,deactivated_at)
      VALUES ($1::text,split_part($1::text,'.',1),$1::text,$1::text,$2,$3,CASE WHEN $3 THEN NULL ELSE now() END) RETURNING id
    ) INSERT INTO public.role_permissions (role_id,permission_id)
      SELECT r.id,p.id FROM public.roles r CROSS JOIN permission p WHERE r.code = ANY($4)`, [code, assignable, active, roles]);
  }
  const grants = {
    reader: ['FIXTURE_READER','FIXTURE_INACTIVE'],
    editor: ['FIXTURE_EDITOR'],
    combined: ['FIXTURE_READER','FIXTURE_EDITOR','FIXTURE_INVENTORY','ADMIN'],
  };
  for (const [name, roles] of Object.entries(grants)) {
    await pool.query(`INSERT INTO public.staff_roles (staff_profile_id,role_id)
      SELECT p.id,r.id FROM public.staff_profiles p CROSS JOIN public.roles r
      WHERE p.user_id = $1 AND r.code = ANY($2)`, [ids[name], roles]);
  }
  if (management) {
    const { catalogue } = require('../../src/modules/staff/services/staffManagementPolicy');
    for (const item of catalogue.filter(permission => permission.assignable)) {
      await pool.query(`INSERT INTO public.permissions(code,module,display_name,description,is_operationally_assignable)
        VALUES ($1,$2,$3,$4,true) ON CONFLICT(code) DO UPDATE SET is_active=true,deactivated_at=NULL`,
        [item.code,item.module,item.name,item.description]);
    }
    for (const [code,name] of [['CAFE_OPERATOR','Café Operator'],['INVENTORY_OPERATOR','Inventory Operator']]) {
      await pool.query('INSERT INTO public.roles(code,name,display_name) VALUES ($1,$1,$2)',[code,name]);
      await pool.query(`INSERT INTO public.role_permissions(role_id,permission_id)
        SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p WHERE r.code=$1 AND p.code=ANY($2)`,
        [code,catalogue.filter(item => item.defaults.includes(code)).map(item => item.code)]);
    }
  }
  return { pool, emails, ids, password, rollback: () => guardedSql(pool, management ? managementRollback : rollback) };
}

module.exports = { startOperationalStaffFixture };
