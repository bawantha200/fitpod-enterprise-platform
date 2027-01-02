const assert = require('node:assert/strict');
const { PassThrough, Writable } = require('node:stream');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const { provisionStaff } = require('../src/modules/staff/services/staffProvisioning');
const { createStaffPrompt, verifyTarget } = require('../scripts/provision-staff.cjs');

const id = '11111111-1111-4111-8111-111111111111';
const input = {
  name: 'Fixture Operator', email: ' Admin@EXAMPLE.INVALID ', employeeCode: 'FIT-001', role: 'ADMIN',
  password: 'synthetic high entropy 79+ fixture', confirmPassword: 'synthetic high entropy 79+ fixture',
};
const indexes = [
  { table_name: 'users', index_name: 'canonical_email_index', index_key: 'lower(btrim((email)::text))' },
  { table_name: 'staff_profiles', index_name: 'employee_index', index_key: 'employee_code' },
];
const columns = Object.entries({
  users: { id: 'uuid', name: 'character varying', email: 'text', password_hash: 'text', user_type: 'USER-DEFINED', account_status: 'USER-DEFINED' },
  staff_profiles: { user_id: 'uuid', role_id: 'integer', employee_code: 'text', phone: 'character varying', joined_date: 'date' },
  roles: { id: 'integer', name: 'text' },
}).flatMap(([table_name, fields]) => Object.entries(fields).map(([column_name, data_type]) => ({
  table_name, column_name, data_type, is_generated: 'NEVER', is_identity: 'NO',
  is_nullable: ['phone', 'joined_date'].includes(column_name) ? 'YES' : 'NO',
  column_default: column_name === 'id' && table_name === 'users' ? 'gen_random_uuid()' : null,
})));

function fixture(overrides = {}) {
  const statements = [];
  const releaseCalls = [];
  const pool = { async connect() { return {
    async query(sql, values) {
      statements.push({ sql, values });
      if (sql.includes('information_schema.columns')) return { rows: overrides.columns ?? columns };
      if (sql.includes('pg_catalog.pg_index')) return { rows: overrides.indexes ?? indexes };
      if (sql.startsWith('SELECT id FROM public.roles')) return { rows: overrides.roles ?? [{ id: 7 }] };
      if (sql.startsWith('INSERT INTO public.users')) {
        if (overrides.userError) throw overrides.userError;
        return { rows: [{ id }], rowCount: 1 };
      }
      if (sql.startsWith('INSERT INTO public.staff_profiles')) {
        if (overrides.profileError) throw overrides.profileError;
        return { rowCount: 1 };
      }
      if (sql === 'ROLLBACK' && overrides.rollbackError) throw new Error('fixture rollback error');
      assert.match(sql, /^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/);
      return {};
    },
    release(discard) { releaseCalls.push(discard); },
  }; } };
  return { pool, statements, releaseCalls };
}

for (const role of ['ADMIN', 'CAFE_STAFF']) {
  test(`provisions ${role} with a bcrypt hash and atomic profile creation`, async () => {
    const { pool, statements, releaseCalls } = fixture();
    const account = await provisionStaff(pool, { ...input, role, phone: '+94 77 123 4567', joinedDate: '2024-02-29' });
    assert.deepEqual(account, { id, name: input.name, email: 'admin@example.invalid', userType: 'STAFF', role, employeeCode: 'FIT-001' });
    const roleQuery = statements.find(({ sql }) => sql.startsWith('SELECT id FROM public.roles'));
    assert.deepEqual(roleQuery.values, [role]);
    const inserts = statements.filter(({ sql }) => sql.startsWith('INSERT'));
    assert.match(inserts[0].sql, /VALUES \(\$1, \$2, \$3, 'STAFF', 'ACTIVE'\)/);
    assert.match(inserts[0].values[2], /^\$2[aby]\$10\$/);
    assert.equal(await bcrypt.compare(input.password, inserts[0].values[2]), true);
    assert.deepEqual(inserts[1].values, [id, 7, 'FIT-001', '+94 77 123 4567', '2024-02-29']);
    assert.equal(statements[0].sql, 'BEGIN');
    assert.equal(statements.at(-1).sql, 'COMMIT');
    assert.deepEqual(releaseCalls, [false]);
  });
}

test('rejects invalid identity, role, optional fields, and password before connecting', async () => {
  const pool = { connect: () => assert.fail('invalid input reached the database') };
  for (const [change, error] of [
    [{ role: 'CUSTOMER' }, /Select ADMIN/], [{ email: 'invalid' }, /email/], [{ name: 'x\x1b[0m' }, /name/],
    [{ employeeCode: 'bad code' }, /employee code/], [{ phone: '+94 invalid' }, /phone/],
    [{ joinedDate: '2100-02-29' }, /joined date/], [{ password: 'weak' }, /8 characters/],
    [{ password: 'é'.repeat(37) }, /72 UTF-8 bytes/], [{ confirmPassword: 'different' }, /do not match/],
  ]) await assert.rejects(provisionStaff(pool, { ...input, ...change }), error);
});

test('legacy ADMIN provisioning accepts eight characters without changing the legacy Cafe rule', async () => {
  const password = 'T7!Qw4#n';
  const valid = fixture();
  await provisionStaff(valid.pool, { ...input, password, confirmPassword: password });
  const insert = valid.statements.find(({ sql }) => sql.startsWith('INSERT INTO public.users'));
  assert.equal(await bcrypt.compare(password, insert.values[2]), true);
  const invalid = { connect: () => assert.fail('invalid input reached the database') };
  await assert.rejects(provisionStaff(invalid, { ...input, role: 'CAFE_STAFF', password, confirmPassword: password }), /15 characters/);
});

test('missing roles, required fields, unique indexes, and optional column support block inserts', async () => {
  for (const [overrides, values, error] of [
    [{ roles: [] }, input, /role must already exist/],
    [{ indexes: indexes.slice(0, 1) }, input, /unique canonical email and employee code/],
    [{ columns: columns.filter(column => column.column_name !== 'joined_date') }, { ...input, joinedDate: '2026-12-12' }, /schema/],
    [{ columns: columns.map(column => column.column_name === 'phone' ? { ...column, is_nullable: 'NO' } : column) },
      input, /additional staff fields/],
  ]) {
    const { pool, statements } = fixture(overrides);
    await assert.rejects(provisionStaff(pool, values), error);
    assert.ok(!statements.some(({ sql }) => sql.startsWith('INSERT')));
    assert.equal(statements.at(-1).sql, 'ROLLBACK');
  }
});

test('a duplicate canonical email protects an existing Customer and never updates it', async () => {
  const { pool, statements } = fixture({ userError: { code: '23505', constraint: 'canonical_email_index' } });
  await assert.rejects(provisionStaff(pool, input), /email is already in use/);
  assert.ok(!statements.some(({ sql }) => /UPDATE|INSERT INTO public.staff_profiles/.test(sql)));
  assert.equal(statements.at(-1).sql, 'ROLLBACK');
});

test('duplicate employee code or profile failure rolls back the entire transaction', async () => {
  for (const [profileError, message] of [
    [{ code: '23505', constraint: 'employee_index' }, /employee code is already in use/],
    [new Error('private fixture backend detail'), /^Error: The staff account creation could not be confirmed\.$/],
  ]) {
    const { pool, statements } = fixture({ profileError });
    await assert.rejects(provisionStaff(pool, input), message);
    assert.ok(statements.some(({ sql }) => sql.startsWith('INSERT INTO public.users')));
    assert.equal(statements.at(-1).sql, 'ROLLBACK');
    assert.ok(!statements.some(({ sql }) => sql === 'COMMIT'));
  }
});

test('concurrent duplicate provisioning relies on the canonical index and sanitizes the losing write', async () => {
  let reserved = false;
  const winner = fixture();
  const loser = fixture({ userError: { code: '23505', constraint: 'canonical_email_index', detail: 'private fixture' } });
  const pool = { async connect() {
    if (reserved) return loser.pool.connect();
    reserved = true;
    return winner.pool.connect();
  } };
  const results = await Promise.allSettled([provisionStaff(pool, input), provisionStaff(pool, input)]);
  assert.deepEqual(results.map(result => result.status), ['fulfilled', 'rejected']);
  assert.match(results[1].reason.message, /email is already in use/);
  assert.equal(winner.statements.at(-1).sql, 'COMMIT');
  assert.equal(loser.statements.at(-1).sql, 'ROLLBACK');
});

test('operator prompt hides password input and requires a terminal', async () => {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const captured = [];
  stdout.on('data', chunk => captured.push(String(chunk)));
  assert.throws(() => createStaffPrompt(stdin, stdout), /interactive terminal/);
  stdin.isTTY = stdout.isTTY = true;
  stdin.setRawMode = mode => { stdin.isRaw = mode; };
  const prompt = createStaffPrompt(stdin, stdout);
  try {
    const entry = prompt.ask('Password: ', true);
    stdin.write(input.password + '\n');
    assert.equal(await entry, input.password);
    assert.equal(captured.join(''), 'Password: \n');
  } finally {
    prompt.close();
  }
  assert.equal(stdin.isRaw, false);
});

test('hidden password keystrokes never enter a backed-up terminal output queue', async () => {
  const stdin = new PassThrough();
  const captured = [];
  const output = new Writable({
    write(chunk, encoding, callback) {
      setTimeout(() => { captured.push(String(chunk)); callback(); }, 5);
    },
  });
  stdin.isTTY = output.isTTY = true;
  stdin.setRawMode = () => {};
  const prompt = createStaffPrompt(stdin, output);
  try {
    const visible = prompt.ask('Employee code: ');
    stdin.write('TEST-01\n');
    assert.equal(await visible, 'TEST-01');
    const secret = prompt.ask('Password: ', true);
    stdin.write(input.password + '\n');
    assert.equal(await secret, input.password);
  } finally {
    prompt.close();
  }
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(!captured.join('').includes(input.password));
});

test('operator target must match independent Neon identifiers and excludes credentials from display', () => {
  const env = { DATABASE_URL: 'postgres://fixture:private@approved.neon.tech/fitpod',
    FITPOD_AUTH_DB_HOST: 'approved.neon.tech', FITPOD_AUTH_DB_NAME: 'fitpod' };
  assert.equal(verifyTarget(env), 'approved.neon.tech/fitpod');
  assert.throws(() => verifyTarget({ ...env, FITPOD_AUTH_DB_NAME: 'wrong' }), /approved Neon target/);
});
