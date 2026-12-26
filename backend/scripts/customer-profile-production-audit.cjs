const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { resolve, join } = require('node:path');
const { getCACertificates } = require('node:tls');
const { parseEnv } = require('node:util');

const production = Object.freeze({
  host: 'ep-misty-wind-aop7ebup.c-2.ap-southeast-1.aws.neon.tech', port: '5432',
  database: 'fitpod_db', branch: 'br-green-sunset-ao1gag58', endpoint: 'ep-misty-wind-aop7ebup',
  role: 'neondb_owner', appRole: 'neondb_owner',
});
const sqlFile = resolve(__dirname, '../database/checks/customer_profile_production_readiness.sql');
const sqlHash = '83e81794f02281b82271a678452c3d21bd2081330454d69f340152f02d76968d';
const psql = process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin/psql.exe' : '/usr/bin/psql';
const fail = code => Object.assign(new Error(code), { code });

function loadAuditSql() {
  const source = readFileSync(sqlFile);
  if (createHash('sha256').update(source).digest('hex') !== sqlHash) throw fail('unreviewed-sql');
  const wrapped = source.toString('utf8').match(/\/\* FITPOD_CUSTOMER_PROFILE_AUDIT\r?\n([\s\S]+)\r?\nFITPOD_CUSTOMER_PROFILE_AUDIT \*\/\s*$/);
  if (!wrapped || /\/\*|\*\//.test(wrapped[1])) throw fail('invalid-sql-envelope');
  return wrapped[1] + '\n';
}

function failureCode(stderr) {
  if (/division by zero/i.test(stderr)) return 'identity-guard-rejected';
  if (/does not support SSL|SSL was required/i.test(stderr)) return 'tls-required';
  if (/does not match host name|hostname mismatch/i.test(stderr)) return 'hostname-verification-failed';
  if (/certificate|SSL error|TLS error/i.test(stderr)) return 'certificate-verification-failed';
  if (/lock timeout|statement timeout/i.test(stderr)) return 'database-timeout';
  if (/permission denied/i.test(stderr)) return 'audit-permission-denied';
  if (/does not exist/i.test(stderr)) return 'required-object-missing';
  return 'connection-or-query-failed';
}

async function runVerifiedPsql({ executable, target, connection, caFile, sql }) {
  if (connection.host !== target.host || connection.database !== target.database ||
      connection.role !== target.role || connection.port !== target.port || !connection.password) {
    throw fail('unapproved-connection');
  }
  // Clear libpq overrides, including service files, hostaddr, and options.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
  Object.assign(env, {
    PGHOST: target.host, PGPORT: target.port, PGDATABASE: target.database, PGUSER: target.role,
    PGPASSWORD: connection.password, PGSSLMODE: 'verify-full', PGSSLROOTCERT: caFile,
    PGGSSENCMODE: 'disable', PGCONNECT_TIMEOUT: '5', PGAPPNAME: 'fitpod_customer_profile_readiness',
  });
  if (connection.channelBinding) env.PGCHANNELBINDING = 'require';
  const args = [
    '-X', '-w', '--csv', '-P', 'footer=off', '-v', 'ON_ERROR_STOP=1',
    '-v', 'expected_database=' + target.database, '-v', 'expected_branch=' + target.branch,
    '-v', 'expected_endpoint=' + target.endpoint, '-v', 'audit_role=' + target.role,
    '-v', 'app_role=' + target.appRole, '-f', '-',
  ];
  return new Promise((resolveRun, rejectRun) => {
    // One psql process and one libpq connection for the guard and all queries.
    const child = spawn(executable, args, { env, windowsHide: true });
    let stdout = '', stderr = '', stopped;
    const timeout = setTimeout(() => { stopped = 'audit-wall-timeout'; child.kill('SIGKILL'); }, 60_000);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 4 * 1024 * 1024) { stopped = 'audit-output-limit'; child.kill('SIGKILL'); }
    });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-32768); });
    child.stdin.on('error', () => {});
    child.on('error', () => { stopped = 'psql-unavailable'; });
    child.on('close', status => {
      clearTimeout(timeout);
      if (stopped || status !== 0) {
        // Never print raw libpq diagnostics or partial production results.
        return rejectRun(fail(stopped || failureCode(stderr)));
      }
      resolveRun(stdout);
    });
    child.stdin.end(sql);
  });
}

function readProductionConnection() {
  const cfg = parseEnv(readFileSync(resolve(__dirname, '../.env'), 'utf8'));
  if (process.env.DATABASE_URL || process.env.FITPOD_SHARED_STAFF_DATABASE_URL) throw fail('unexpected-shell-override');
  const pooled = new URL(cfg.DATABASE_URL), staff = new URL(cfg.FITPOD_SHARED_STAFF_DATABASE_URL);
  const direct = pooled.hostname.replace(/-pooler(?=\.)/, '');
  if (!['postgres:', 'postgresql:'].includes(pooled.protocol) ||
      direct !== production.host || staff.hostname !== production.host ||
      decodeURIComponent(staff.username) !== 'fitpod_staff_app' || decodeURIComponent(staff.pathname) !== '/' + production.database ||
      cfg.DATABASE_NEON_BRANCH_ID !== production.branch ||
      ![...pooled.searchParams.keys()].every(k => ['sslmode', 'channel_binding', 'application_name'].includes(k))) {
    throw fail('unapproved-local-configuration');
  }
  return { host: direct, port: pooled.port || '5432', database: decodeURIComponent(pooled.pathname.slice(1)),
    role: decodeURIComponent(pooled.username), password: decodeURIComponent(pooled.password),
    channelBinding: pooled.searchParams.get('channel_binding') === 'require' };
}

function csvRows(output) {
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let i = 0; i < output.length; i++) {
    const c = output[i];
    if (c === '"') {
      if (quoted && output[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ',') { row.push(value); value = ''; }
    else if (!quoted && c === '\n') {
      row.push(value.replace(/\r$/, ''));
      if (row.some(Boolean)) rows.push(row);
      row = []; value = '';
    } else value += c;
  }
  if (value || row.length) rows.push([...row, value]);
  return rows;
}

function summarize(output) {
  const headers = new Set(['database', 'name', 'table_name', 'tablename', 'missing_profiles_all',
    'invalid_wallet_balances', 'candidates', 'invalid_refund_links', 'wallet_related_audit_events',
    'possible_wallet_archive_tables', 'booking_participants_without_wallet', 'cafe_order_customers_without_wallet',
    'null_user_type', 'google_mappings', 'active_customers_without_supported_sign_in', 'invalid_staff_profile_identities',
    'migration_id', 'staff_api', 'rolname', 'can_read_users_composite', 'owner', 'photos']);
  const rows = csvRows(output);
  if (rows.at(-1)?.[0] !== 'ROLLBACK') throw fail('rollback-unconfirmed');
  let header, key;
  const info = { identity: null, tables: {}, columns: {}, constraints: {}, indexes: {}, triggers: {},
    policies: {}, countsAndFlags: {}, permissions: {}, roles: {}, staffLedger: {} };
  const id = value => /^[a-z_][a-z0-9_]{0,62}$/i.test(value || '') ? value : 'other';
  const append = (object, key, value) => (object[id(key)] ??= []).push(value);
  for (const row of rows.slice(0, -1)) {
    if (headers.has(row[0])) { header = row; key = row.join(','); continue; }
    if (!header || row.length !== header.length) continue;
    const x = Object.fromEntries(header.map((h, i) => [h, row[i]]));
    if (key.startsWith('database,')) {
      if (x.database !== production.database || x.branch !== production.branch || x.endpoint !== production.endpoint ||
          x.role !== production.role) throw fail('unexpected-identity-report');
      info.identity = { database: x.database, branch: x.branch, endpoint: x.endpoint, role: x.role,
        postgres: x.postgres_version, clientTls: 'verify-full', computePgSsl: x.compute_pg_ssl === 't',
        computePgSslVersion: x.compute_pg_ssl_version || null };
    } else if (key.startsWith('name,present,')) {
      info.tables[id(x.name)] = x.present === 't' ? { kind: x.relkind, rls: x.relrowsecurity === 't' } : false;
    } else if (key.startsWith('table_name,column_name,data_type,')) {
      append(info.columns, x.table_name, { name: id(x.column_name), type: x.data_type,
        nullable: x.is_nullable === 'YES', hasDefault: x.column_default !== '' });
    } else if (key.startsWith('table_name,conname,')) {
      const definition = /^(?:FOREIGN KEY \([a-z0-9_, ]+\) REFERENCES [a-z0-9_.]+\([a-z0-9_, ]+\)(?: ON DELETE (?:CASCADE|SET NULL|RESTRICT|NO ACTION))?|(?:PRIMARY KEY|UNIQUE) \([a-z0-9_, ]+\))$/i.test(x.definition) ? x.definition : undefined;
      append(info.constraints, x.table_name, { name: id(x.conname), validated: x.convalidated === 't', definition });
    } else if (key.startsWith('table_name,index_name,')) {
      append(info.indexes, x.table_name, { name: id(x.index_name), valid: x.indisvalid === 't' && x.indisready === 't',
        unique: x.indisunique === 't', canonicalEmail: /lower\(btrim\(\(?email\b/.test(x.definition) && !/\bWHERE\b/i.test(x.definition) });
    } else if (key.startsWith('table_name,tgname,')) {
      append(info.triggers, x.table_name, { name: id(x.tgname), enabled: x.tgenabled, function: id(x.function_name), securityDefiner: x.security_definer === 't' });
    } else if (key.startsWith('tablename,policyname,')) {
      append(info.policies, x.tablename, { name: id(x.policyname), command: x.cmd });
    } else if (key.startsWith('table_name,privilege,')) {
      const p = info.permissions[id(x.table_name)] ??= { present: x.table_present === 't', allowed: 0, missing: [] };
      if (x.allowed === 't') p.allowed++;
      else p.missing.push(x.privilege + (x.column_name ? ' ' + id(x.column_name) : ''));
    } else if (key.startsWith('rolname,')) {
      info.roles[id(x.rolname)] = { canLogin: x.rolcanlogin === 't', superuser: x.rolsuper === 't',
        bypassRls: x.rolbypassrls === 't', schemaUsage: x.public_schema_usage === 't' };
    } else if (key.startsWith('migration_id,')) {
      info.staffLedger[id(x.migration_id)] = { matching: Number(x.active_matching), mismatched: Number(x.active_mismatched) };
    } else {
      for (const [name, value] of Object.entries(x)) {
        if (/^[0-9]+$/.test(value)) info.countsAndFlags[name] = value;
        else if (value === 't' || value === 'f') info.countsAndFlags[name] = value === 't';
        else if (name === 'owner') info.countsAndFlags.photoOwner = id(value);
      }
    }
  }
  if (!info.identity || !Object.hasOwn(info.countsAndFlags, 'missing_profiles_active') ||
      !Object.hasOwn(info.countsAndFlags, 'can_read_users_composite')) throw fail('incomplete-audit-output');
  return info;
}

async function main() {
  if (process.argv.length !== 2) throw fail('no-command-line-overrides');
  const sql = loadAuditSql();
  const connection = readProductionConnection();
  const directory = mkdtempSync(join(tmpdir(), 'fitpod-audit-ca-'));
  const caFile = join(directory, 'roots.pem');
  try {
    writeFileSync(caFile, getCACertificates('bundled').join('\n') + '\n', { mode: 0o600 });
    const output = await runVerifiedPsql({ executable: psql, target: production, connection, caFile, sql });
    console.log(JSON.stringify({ status: 'rolled back and disconnected', host: production.host, findings: summarize(output) }));
  } finally {
    try { unlinkSync(caFile); } finally { rmdirSync(directory); }
  }
}

if (require.main === module) main().catch(error => {
  const code = /^(?:[a-z]+-)+[a-z]+$/.test(error.code || '') ? error.code : 'local-audit-launch-failed';
  console.error(JSON.stringify({ status: 'stopped', reason: code }));
  process.exitCode = 1;
});

module.exports = { loadAuditSql, runVerifiedPsql };
