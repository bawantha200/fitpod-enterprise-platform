const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { promisify } = require('node:util');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { pgBin, startFixtureDatabase } = require('../tests/fixtures/staffSessionPostgres');
const { loadAuditSql, runVerifiedPsql } = require('../scripts/customer-profile-production-audit.cjs');

const exec = promisify(execFile);
const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : '/usr/bin/openssl';

test('production audit enforces trusted TLS and the SQL guard before readiness queries',
  { skip: !pgBin, timeout: 110_000 }, async t => {
    const pool = await startFixtureDatabase(t, { initialize: async () => {} });
    const { host, port, user, password } = pool.options;
    assert.equal(host, '127.0.0.1');
    const target = { host, port: String(port), database: 'postgres', role: user, appRole: user,
      branch: 'fixture-branch', endpoint: 'fixture-endpoint' };
    const connection = { host, port: target.port, database: target.database, role: user, password };
    const root = await fs.mkdtemp(join(tmpdir(), 'fitpod-audit-tls-test-'));
    const cert = join(root, 'server.crt'), key = join(root, 'server.key');
    const otherCert = join(root, 'other.crt'), otherKey = join(root, 'other.key');
    t.after(async () => {
      for (const path of [cert, key, otherCert, otherKey]) await fs.unlink(path).catch(() => {});
      await fs.rmdir(root);
    });

    const certificate = (out, privateKey) => exec(openssl, [
      'req', '-new', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=fixture-only.invalid', '-addext', 'subjectAltName=IP:127.0.0.1',
      '-keyout', privateKey, '-out', out,
    ], { timeout: 15000, windowsHide: true });
    await Promise.all([certificate(cert, key), certificate(otherCert, otherKey)]);
    if (process.platform !== 'win32') await fs.chmod(key, 0o600);

    const fullSql = loadAuditSql();
    const start = fullSql.indexOf('SELECT current_database() AS database');
    const end = fullSql.lastIndexOf('ROLLBACK;\n\\else');
    assert.ok(start > 0 && end > start);
    // Exercise the exact guard and its failure branch. The readiness body is a local marker.
    const guardProbe = fullSql.slice(0, start) + "SELECT 'readiness-query-reached' AS marker;\n" + fullSql.slice(end);
    const fixtureIdentity = "SET neon.branch_id = 'fixture-branch'; SET neon.endpoint_id = 'fixture-endpoint';\n";
    const psql = join(pgBin, process.platform === 'win32' ? 'psql.exe' : 'psql');
    const run = ({ sql, caFile = cert, expected = target, login = connection } = {}) => runVerifiedPsql({
      executable: psql, target: expected, connection: login, caFile, sql: sql ?? fixtureIdentity + guardProbe,
    });

    // A caller's libpq environment cannot downgrade the launcher.
    const inheritedSsl = process.env.PGSSLMODE;
    process.env.PGSSLMODE = 'disable';
    try { await assert.rejects(run(), { code: 'tls-required' }); }
    finally {
      if (inheritedSsl === undefined) delete process.env.PGSSLMODE;
      else process.env.PGSSLMODE = inheritedSsl;
    }

    const sqlLiteral = value => "'" + value.replaceAll('\\', '/').replaceAll("'", "''") + "'";
    await pool.query('ALTER SYSTEM SET ssl_cert_file = ' + sqlLiteral(cert));
    await pool.query('ALTER SYSTEM SET ssl_key_file = ' + sqlLiteral(key));
    await pool.query("ALTER SYSTEM SET ssl = 'on'");
    await pool.query('SELECT pg_reload_conf()');
    for (let i = 0; i < 25 && (await pool.query('SHOW ssl')).rows[0].ssl !== 'on'; i++) await delay(200);
    assert.equal((await pool.query('SHOW ssl')).rows[0].ssl, 'on');

    await assert.rejects(run({ caFile: otherCert }), { code: 'certificate-verification-failed' });
    await assert.rejects(run({ expected: { ...target, host: 'localhost' }, login: { ...connection, host: 'localhost' } }),
      { code: 'hostname-verification-failed' });
    await assert.rejects(run({ login: { ...connection, host: 'localhost' } }), { code: 'unapproved-connection' });

    const rejects = [
      ['database', '\\set expected_database incorrect_database\n' + fixtureIdentity + guardProbe],
      ['branch', fixtureIdentity.replace('fixture-branch', 'wrong-branch') + guardProbe],
      ['endpoint', fixtureIdentity.replace('fixture-endpoint', 'wrong-endpoint') + guardProbe],
      ['role', '\\set audit_role incorrect_role\n' + fixtureIdentity + guardProbe],
      ['read-only', fixtureIdentity + guardProbe.replace('REPEATABLE READ READ ONLY', 'REPEATABLE READ READ WRITE')],
      ['isolation', fixtureIdentity + guardProbe.replace('REPEATABLE READ READ ONLY', 'READ COMMITTED READ ONLY')],
    ];
    for (const [reason, sql] of rejects) {
      await assert.rejects(run({ sql }), { code: 'identity-guard-rejected' }, reason);
    }

    const passed = await run();
    assert.match(passed, /readiness-query-reached/);
    assert.match(passed, /ROLLBACK/);
    const standalone = await fs.readFile(resolve(__dirname, '../database/checks/customer_profile_production_readiness.sql'), 'utf8');
    assert.equal((await run({ sql: standalone })).trim(), '');
  });
