function databasePoolOptions(value) {
  if (!value) throw new Error("DATABASE_URL must identify the FitPod PostgreSQL endpoint.");
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid FitPod PostgreSQL endpoint.");
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
      ['host', 'hostaddr', 'port', 'database', 'dbname', 'service'].some(key => url.searchParams.has(key))) {
    throw new Error("Invalid FitPod PostgreSQL endpoint.");
  }
  // pg parses TLS options in the connection string after the explicit SSL object.
  for (const key of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) {
    url.searchParams.delete(key);
  }
  return { connectionString: url.href, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 5000 };
}

module.exports = { databasePoolOptions };
