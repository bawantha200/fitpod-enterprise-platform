const { databasePoolOptions } = require("../src/shared/db/databasePoolOptions");

const productionEndpoint = "ep-misty-wind-aop7ebup";
const endpointId = hostname => hostname.split(".")[0].replace(/-pooler$/, "");
const branchIdPattern = /^br-[a-z0-9-]+$/i;
const requiredColumns = {
  users: ["id", "email", "name", "password_hash", "user_type", "account_status", "deleted_at"],
  customer_profiles: ["id", "user_id", "phone", "height", "weight"],
  user_auth_providers: ["id", "user_id", "provider", "provider_user_id", "direct_issuer"],
  revoked_auth_sessions: ["token_hash", "expires_at"],
  direct_social_google_challenges: ["proof_hash", "nonce_hash", "expires_at"],
  direct_social_consumed_credentials: ["provider", "credential_hash", "expires_at"],
};

function readTestDatabase(env) {
  if (!env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required for Android HTTPS testing.");
  const options = databasePoolOptions(env.TEST_DATABASE_URL);
  const target = new URL(options.connectionString);
  const primary = new URL(databasePoolOptions(env.DATABASE_URL).connectionString);
  const endpoint = endpointId(target.hostname);
  const database = decodeURIComponent(target.pathname.slice(1));
  if (!/^ep-[a-z0-9-]+$/.test(endpoint) || !target.hostname.endsWith(".neon.tech") ||
      endpoint === productionEndpoint || endpoint === endpointId(primary.hostname) ||
      !target.username || !target.password || !database || database.includes("/") ||
      [...target.searchParams.keys()].some(key => !["channel_binding", "application_name"].includes(key))) {
    throw new Error("TEST_DATABASE_URL must identify an isolated Neon database endpoint.");
  }
  const expectedBranch = env.TEST_DATABASE_NEON_BRANCH_ID;
  const primaryBranch = env.DATABASE_NEON_BRANCH_ID;
  if (expectedBranch && (!branchIdPattern.test(expectedBranch) || expectedBranch === primaryBranch)) {
    throw new Error("The expected test branch must be a distinct Neon branch ID.");
  }
  return { options, database, endpoint, expectedBranch, primaryBranch };
}

async function verifyTestDatabase({ options, database, endpoint, expectedBranch, primaryBranch }) {
  const { Pool } = require("pg");
  const pool = new Pool({ ...options, max: 1, connectionTimeoutMillis: 15000 });
  try {
    const client = await pool.connect();
    try {
      const stream = client.connection.stream;
      if (stream.encrypted !== true || stream.authorized !== true) throw new Error("Unverified PostgreSQL TLS.");
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '8s'");
      const { rows: [identity] } = await client.query(`
        SELECT current_database() AS name, current_setting('neon.branch_id', true) AS branch,
          current_setting('neon.endpoint_id', true) AS endpoint,
          current_setting('transaction_read_only') = 'on' AS read_only,
          NOT pg_is_in_recovery() AND current_setting('default_transaction_read_only') = 'off' AS writable_compute
      `);
      if (identity.name !== database || identity.endpoint !== endpoint || !identity.read_only ||
          !branchIdPattern.test(identity.branch || "") ||
          identity.branch === primaryBranch || (expectedBranch && identity.branch !== expectedBranch)) {
        throw new Error("Unexpected test database identity.");
      }
      const { rows } = await client.query(`
        SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])
      `, [Object.keys(requiredColumns)]);
      const found = new Set(rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`));
      const missingColumns = Object.entries(requiredColumns).flatMap(([table, columns]) =>
        columns.map(column => `${table}.${column}`).filter(column => !found.has(column)));
      return {
        databaseNameMatches: true,
        endpointMatches: true,
        branchMatches: Boolean(expectedBranch),
        writableCompute: identity.writable_compute,
        tlsProtocol: stream.getProtocol(),
        missingColumns,
      };
    } finally {
      await client.query("ROLLBACK").catch(() => {});
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}

module.exports = { readTestDatabase, verifyTestDatabase };
