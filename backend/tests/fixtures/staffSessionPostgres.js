const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const { Pool } = require('pg');

const pgBin = process.env.FITPOD_STAFF_SESSION_PG_BIN;
const prefix = 'fitpod-staff-session-test-';
const run = (name, args) => promisify(execFile)(path.join(pgBin, name + (process.platform === 'win32' ? '.exe' : '')),
  args, { windowsHide: true, timeout: 35_000 });

async function startFixtureDatabase(t, { initialize = createStaffSessionFixtureSchema, databaseName = 'postgres' } = {}) {
  assert.ok(['postgres', 'fitpod_db'].includes(databaseName));
  const tempRoot = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(tempRoot, prefix));
  const directory = path.join(root, 'data');
  const passwordFile = path.join(root, 'password');
  const password = randomBytes(24).toString('hex');
  let pool;
  t.after(async () => {
    try {
      await pool?.end();
    } finally {
      if (await fs.access(path.join(directory, 'postmaster.pid')).then(() => true, () => false)) {
        await run('pg_ctl', ['-D', directory, '-m', 'fast', '-w', 'stop']);
      }
      const resolved = await fs.realpath(root);
      assert.equal(path.dirname(resolved), tempRoot);
      assert.ok(path.basename(resolved).startsWith(prefix));
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  });
  await fs.writeFile(passwordFile, password + '\n', { mode: 0o600 });
  await run('initdb', ['-D', directory, '--username=fitpod_fixture', '--pwfile=' + passwordFile,
    '--auth=scram-sha-256', '--encoding=UTF8', '--locale=C', '--no-sync']);
  await fs.unlink(passwordFile);
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  await run('pg_ctl', ['-D', directory, '-l', path.join(root, 'postgres.log'),
    '-o', '-h 127.0.0.1 -p ' + port + ' -c fsync=off', '-w', 'start']);
  pool = new Pool({ host: '127.0.0.1', port, user: 'fitpod_fixture', password, database: 'postgres',
    ssl: false, connectionTimeoutMillis: 3000, options: '-c timezone=America/Los_Angeles' });
  const { rows: [actual] } = await pool.query(
    "SELECT current_setting('data_directory') AS directory, host(inet_server_addr()) AS address, current_database() AS db");
  assert.equal(await fs.realpath(actual.directory), await fs.realpath(directory));
  assert.equal(actual.address, '127.0.0.1');
  assert.equal(actual.db, 'postgres');
  if (databaseName !== 'postgres') {
    await pool.query('CREATE DATABASE fitpod_db');
    await pool.end();
    pool = new Pool({ host: '127.0.0.1', port, user: 'fitpod_fixture', password, database: databaseName,
      ssl: false, connectionTimeoutMillis: 3000, options: '-c timezone=America/Los_Angeles' });
    const { rows: [target] } = await pool.query("SELECT current_database() db, host(inet_server_addr()) address, current_setting('data_directory') directory");
    assert.equal(target.db, databaseName);
    assert.equal(target.address, '127.0.0.1');
    assert.equal(await fs.realpath(target.directory), await fs.realpath(directory));
  }
  await initialize(pool);
  // Scoped to this verified temporary data directory. Never accept an external path.
  pool.restartFixture = async () => {
    assert.equal(await fs.realpath(directory),await fs.realpath(actual.directory));
    const options = {host:'127.0.0.1',port,user:'fitpod_fixture',password,database:databaseName,
      ssl:false, connectionTimeoutMillis:3000, options:pool.options.options};
    await pool.end();
    await run('pg_ctl',['-D',directory,'-m','fast','-w','-l',path.join(root,'postgres.log'),'restart']);
    pool = new Pool(options);
    const {rows:[row]} = await pool.query("SELECT current_setting('data_directory') AS directory");
    assert.equal(await fs.realpath(row.directory),await fs.realpath(directory));
    return pool;
  };
  return pool;
}

async function createStaffSessionFixtureSchema(executor) {
  // Fixture DDL exercises the deployed constraints without executing the approved migration.
  await executor.query(`
    CREATE TABLE public.users (
      id uuid PRIMARY KEY, user_type text, account_status text, deleted_at timestamptz,
      name text, email text, password_hash text
    );
    CREATE TABLE public.roles (id int PRIMARY KEY, name text);
    CREATE TABLE public.staff_profiles (
      user_id uuid UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
      role_id int REFERENCES public.roles(id), employee_code text
    );
    CREATE TABLE public.revoked_auth_sessions (token_hash text PRIMARY KEY, expires_at timestamptz);
    CREATE TABLE public.staff_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE
        REFERENCES public.staff_profiles(user_id) ON DELETE CASCADE,
      tab_selector uuid NOT NULL UNIQUE CHECK (tab_selector::text ~
        '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
      portal text NOT NULL CHECK (portal = 'admin'), role_at_issue text NOT NULL CHECK (role_at_issue = 'ADMIN'),
      created_at timestamptz NOT NULL, last_activity_at timestamptz NOT NULL, idle_expires_at timestamptz NOT NULL,
      revoked_at timestamptz, revocation_reason text,
      CHECK (isfinite(created_at) AND isfinite(last_activity_at) AND isfinite(idle_expires_at)
        AND last_activity_at >= created_at AND idle_expires_at = last_activity_at + interval '15 minutes'),
      CHECK ((revoked_at IS NULL AND revocation_reason IS NULL) OR
        (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND isfinite(revoked_at)
          AND revoked_at >= last_activity_at AND revocation_reason IN ('logout','idle_expired','refresh_reuse',
          'account_suspended','account_deleted','role_changed','operator_revoked')
          AND (revocation_reason <> 'idle_expired' OR revoked_at >= idle_expires_at)))
    );
    CREATE INDEX ON public.staff_sessions(user_id);
    CREATE INDEX ON public.staff_sessions(idle_expires_at, id) WHERE revoked_at IS NULL;
    CREATE INDEX ON public.staff_sessions(revoked_at, id) WHERE revoked_at IS NOT NULL;
    CREATE TABLE public.staff_refresh_tokens (
      token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
      session_id uuid NOT NULL REFERENCES public.staff_sessions(id) ON DELETE CASCADE,
      generation int NOT NULL CHECK (generation > 0), issued_at timestamptz NOT NULL, consumed_at timestamptz,
      UNIQUE (session_id, generation),
      CHECK (isfinite(issued_at) AND (consumed_at IS NULL OR (isfinite(consumed_at) AND consumed_at >= issued_at)))
    );
    CREATE UNIQUE INDEX ON public.staff_refresh_tokens(session_id) WHERE consumed_at IS NULL;
  `);
}

module.exports = { pgBin, startFixtureDatabase, createStaffSessionFixtureSchema };
