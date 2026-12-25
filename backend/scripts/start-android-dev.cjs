const { databasePoolOptions } = require("../src/shared/db/databasePoolOptions");
const { readTestDatabase, verifyTestDatabase } = require("./android-dev-test-database.cjs");
const express = require("express");
const rateLimit = require("express-rate-limit");
const { once } = require("node:events");
const { randomBytes, X509Certificate } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createServer } = require("node:https");
const { isIPv4 } = require("node:net");
const { connect, createSecureContext, createServer: createTlsServer, getCACertificates } = require("node:tls");

const productionHost = "ep-misty-wind-aop7ebup-pooler.c-2.ap-southeast-1.aws.neon.tech";
const productionAuthReads = new Set(["/", "/api/health", "/api/auth/me"]);
const productionAuthWrites = new Set([
  "/api/auth/login", "/api/auth/logout", "/api/auth/google/nonce", "/api/auth/google",
  "/api/auth/google/link",
]);
const tunnelAuthReads = new Set(["/", "/api/auth/me"]);
const localAuthWrites = new Set([...productionAuthWrites, "/api/auth/register"]);

function createLocalCustomerAuthApp(pool) {
  const { createAuthRouter, createDirectSocialComposition, handleDirectSocialBodyError } =
    require("../src/modules/customer-identity");
  const app = express();
  app.locals.customerAuthOnly = true;
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const path = req.path;
    const allowed = req.method === "GET" ? tunnelAuthReads : req.method === "POST" ? localAuthWrites : null;
    if (req.socket.localAddress !== "127.0.0.1" || req.socket.remoteAddress !== "127.0.0.1" ||
        req.headers.host !== "127.0.0.1:5001" || req.headers.origin !== undefined || !allowed?.has(path)) {
      return res.status(403).json({ success: false, message: "Only local FitPod customer authentication is available here." });
    }
    res.once("finish", () => console.info("USB customer auth", { method: req.method, path, status: res.statusCode }));
    next();
  });
  app.get("/", (_req, res) => res.json({ success: true, message: "FitPod local customer authentication is running." }));
  app.use("/api/auth", rateLimit({ windowMs: 60_000, max: 5 }), express.json({ limit: "40kb", inflate: false }),
    createAuthRouter(createDirectSocialComposition(pool)), handleDirectSocialBodyError);
  return app;
}

function productionAuthOnly(app) {
  return express().use((request, response, next) => {
    const allowed = request.method === "GET" ? productionAuthReads
      : request.method === "POST" ? productionAuthWrites : null;
    if (!["127.0.0.1:5001", "localhost:5001"].includes(request.headers.host) ||
        request.headers.origin || !allowed?.has(request.path)) {
      return response.status(403).json({ success: false, message: "Only local FitPod authentication is available here." });
    }
    return next();
  }).use(app);
}

function tunnelAuthOnly(app, hostname) {
  return express().use((request, response, next) => {
    const allowed = request.method === "GET" ? tunnelAuthReads
      : request.method === "POST" ? productionAuthWrites : null;
    response.set("Cache-Control", "no-store");
    if (!request.secure || request.headers.host?.toLowerCase() !== `${hostname}:5001` ||
        !allowed?.has(request.path)) {
      return response.status(403).json({ success: false, message: "Only FitPod test authentication is available here." });
    }
    return next();
  }).use(app);
}

function developmentListener(tunnel, env = process.env) {
  const tunnelBindHost = tunnel ? env.FITPOD_ANDROID_DEV_TUNNEL_BIND_HOST : undefined;
  const host = tunnelBindHost || env.FITPOD_ANDROID_DEV_BIND_HOST || "127.0.0.1";
  const tunnelCert = tunnel ? env.FITPOD_ANDROID_DEV_TUNNEL_TLS_CERT_FILE : undefined;
  const tunnelKey = tunnel ? env.FITPOD_ANDROID_DEV_TUNNEL_TLS_KEY_FILE : undefined;
  if (Boolean(tunnelCert) !== Boolean(tunnelKey)) throw new Error("Configure the tunnel certificate and key together.");
  const cert = tunnelCert || env.FITPOD_ANDROID_DEV_TLS_CERT_FILE;
  const key = tunnelKey || env.FITPOD_ANDROID_DEV_TLS_KEY_FILE;
  if (Boolean(cert) !== Boolean(key) || !isIPv4(host)) throw new Error("Invalid development listener settings.");
  const [first, second] = host.split(".").map(Number);
  const privateLan = first === 10 || (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
  if (host !== "127.0.0.1" && (!privateLan || !cert)) {
    throw new Error("LAN access requires TLS and an explicit private interface.");
  }
  return {
    host,
    tls: cert ? { cert: readFileSync(cert), key: readFileSync(key), minVersion: "TLSv1.2" } : null,
  };
}

async function verifyTunnelTls(host, tls) {
  const hostname = process.env.FITPOD_ANDROID_DEV_TUNNEL_HOSTNAME?.toLowerCase();
  const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (!tls || host === "127.0.0.1" || !dnsName.test(hostname || "")) {
    throw new Error("The test tunnel requires a private interface, a TLS certificate and a DNS hostname.");
  }
  const certificate = new X509Certificate(tls.cert);
  const now = Date.now();
  if (!certificate.checkHost(hostname, { subject: "never" }) ||
      certificate.validFromDate.getTime() > now || certificate.validToDate.getTime() <= now) {
    throw new Error("The API certificate must be valid for the configured tunnel hostname.");
  }

  // Prove the complete chain and key work without binding the API or starting Cloudflared.
  const server = createTlsServer(tls, socket => socket.end());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const socket = connect({
      host: "127.0.0.1", port: server.address().port, servername: hostname,
      ca: getCACertificates("bundled"), rejectUnauthorized: true,
    });
    socket.setTimeout(5000, () => socket.destroy(new Error("TLS verification timed out.")));
    try {
      await once(socket, "secureConnect");
    } finally {
      socket.destroy();
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
  return { hostname, expiresAt: certificate.validToDate.toISOString() };
}

async function main() {
  const production = process.argv.includes("--production-auth-only");
  const tunnel = process.argv.includes("--tunnel-auth-only");
  const local = process.argv.includes("--local-auth-only");
  const verify = process.argv.includes("--verify-test-db");
  const verifyTls = process.argv.includes("--verify-tunnel-tls");
  if (local && (production || tunnel || verify || verifyTls)) {
    throw new Error("USB testing requires its own nonproduction mode.");
  }
  if (production && (tunnel || verify || verifyTls)) throw new Error("Testing requires a nonproduction database.");
  if (verifyTls) {
    const { host, tls } = developmentListener(true);
    console.info("Tunnel certificate and public trust chain verified", await verifyTunnelTls(host, tls));
    return;
  }
  const { host, tls } = production || verify || local ? { host: "127.0.0.1", tls: null } : developmentListener(tunnel);
  const test = verify || tunnel || tls || local ? readTestDatabase(process.env) : null;
  if (local && (!test.expectedBranch || test.endpoint !== process.env.TEST_DATABASE_NEON_ENDPOINT_ID ||
      test.database !== "fitpod_db" || process.env.DIRECT_SOCIAL_AUTH_ENABLED !== "true")) {
    throw new Error("USB testing requires an explicit test endpoint and branch and enabled direct social authentication.");
  }
  if (verify) {
    const report = await verifyTestDatabase(test);
    console.info("Read-only Neon authentication preflight", report);
    if (!report.branchMatches || !report.writableCompute || report.missingColumns.length) process.exitCode = 1;
    return;
  }

  if (process.env.NODE_ENV !== "development" ||
      (!production && !local && Buffer.byteLength(process.env.JWT_SECRET || "") < 32)) {
    throw new Error("Configure the Android development environment and its dedicated signing key.");
  }
  if (!test) {
    const target = new URL(databasePoolOptions(process.env.DATABASE_URL).connectionString);
    const endpoint = target.hostname.split(".")[0].replace(/-pooler$/, "");
    if (target.hostname !== process.env.FITPOD_ANDROID_DEV_DB_HOST ||
        decodeURIComponent(target.pathname.slice(1)) !== process.env.FITPOD_ANDROID_DEV_DB_NAME ||
        !target.hostname.endsWith(".neon.tech") ||
        (production ? target.hostname !== productionHost || target.username !== "neondb_owner" ||
          process.env.FITPOD_ANDROID_DEV_DB_NAME !== "fitpod_db" : endpoint === "ep-misty-wind-aop7ebup")) {
      throw new Error("Configure the explicitly approved Android development database.");
    }
  }

  if (production || local) {
    process.env.JWT_SECRET = randomBytes(64).toString("hex");
  }
  if (production) {
    process.env.FITPOD_ANDROID_AUTH_EVIDENCE = "true";
  }
  const tunnelHostname = tunnel ? (await verifyTunnelTls(host, tls)).hostname : null;
  if (tls && !tunnel) createSecureContext(tls);
  if (test) {
    const report = await verifyTestDatabase(test);
    if (!report.branchMatches || !report.writableCompute || report.missingColumns.length) {
      console.error("Read-only Neon authentication preflight blocked startup", report);
      throw new Error("The test database is not ready.");
    }
    if (local) console.info("USB customer auth test database verified", report);
    // Bind the shared app pool to the verified test target in this launcher process only.
    process.env.DATABASE_URL = test.options.connectionString;
  }

  const pool = require("../src/shared/db/db");
  try {
    if (!test) {
      const { rows: [schema] } = await pool.query(`SELECT current_database() AS name,
        to_regclass('public.revoked_auth_sessions') IS NOT NULL AS revocation,
        to_regclass('public.direct_social_google_challenges') IS NOT NULL AS challenges,
        to_regclass('public.direct_social_consumed_credentials') IS NOT NULL AS replay,
        EXISTS (SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid = to_regclass('public.users_fitpod_canonical_email_unique')
          AND indrelid = 'public.users'::regclass AND indisunique AND indisvalid AND indpred IS NULL
          AND pg_get_expr(indexprs, indrelid) IN ('lower(btrim((email)::text))', 'lower(btrim(email))')) AS canonical_email,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
          AND table_name = 'user_auth_providers' AND column_name = 'direct_issuer') AS provenance`);
      const directSocialReady = schema.challenges && schema.replay && schema.provenance;
      if (schema.name !== process.env.FITPOD_ANDROID_DEV_DB_NAME || !schema.revocation ||
          ((production || process.env.DIRECT_SOCIAL_AUTH_ENABLED === 'true') && !directSocialReady) ||
          (production && !schema.canonical_email)) {
        throw new Error("The development auth schema is incomplete.");
      }
    }
    const app = local ? createLocalCustomerAuthApp(pool) : require("../src/app");
    const onListening = () => console.info(`FitPod Android development API listening on ${tls ? "https" : "http"}://${host}:5001`);
    const httpApp = production ? productionAuthOnly(app) : app;
    const server = tls ? createServer(tls, tunnel ? tunnelAuthOnly(app, tunnelHostname) : app)
      .listen(5001, host, onListening)
      : httpApp.listen(5001, host, onListening);
    server.on("error", async error => {
      console.error("FitPod Android development API failed to listen", { code: error.code });
      await pool.end();
      process.exitCode = 1;
    });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

if (require.main === module) {
  main().catch(error => {
    if (process.argv.includes("--verify-tunnel-tls")) {
      const code = /^[A-Z0-9_]+$/.test(error.code || "") ? error.code : "INVALID_TUNNEL_TLS";
      console.error("FitPod tunnel certificate verification failed", { code });
    } else {
      console.error("FitPod Android development API requires an approved database, signing key, auth schema, and valid listener settings.");
    }
    process.exitCode = 1;
  });
}

module.exports = { createLocalCustomerAuthApp, developmentListener, tunnelAuthOnly };
