const { databasePoolOptions } = require("../src/config/databasePoolOptions");
const express = require("express");
const { randomBytes } = require("node:crypto");

const productionHost = "ep-misty-wind-aop7ebup-pooler.c-2.ap-southeast-1.aws.neon.tech";
const productionAuthReads = new Set(["/", "/api/health", "/api/auth/me"]);
const productionAuthWrites = new Set([
  "/api/auth/login", "/api/auth/logout", "/api/auth/google/nonce", "/api/auth/google",
  "/api/auth/google/link", "/api/auth/facebook", "/api/auth/facebook/link",
]);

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

async function main() {
  const target = new URL(databasePoolOptions(process.env.DATABASE_URL).connectionString);
  const endpoint = target.hostname.split(".")[0].replace(/-pooler$/, "");
  const production = process.argv.includes("--production-auth-only");
  if (process.env.NODE_ENV !== "development" || target.hostname !== process.env.FITPOD_ANDROID_DEV_DB_HOST ||
      decodeURIComponent(target.pathname.slice(1)) !== process.env.FITPOD_ANDROID_DEV_DB_NAME ||
      !target.hostname.endsWith(".neon.tech") ||
      (production ? target.hostname !== productionHost || target.username !== "neondb_owner" ||
        process.env.FITPOD_ANDROID_DEV_DB_NAME !== "fitpod_db"
        : endpoint === "ep-misty-wind-aop7ebup" || Buffer.byteLength(process.env.JWT_SECRET || "") < 32)) {
    throw new Error("Configure the explicitly approved development database and a dedicated signing key.");
  }
  if (production) {
    process.env.JWT_SECRET = randomBytes(64).toString("hex");
    process.env.FITPOD_ANDROID_AUTH_EVIDENCE = "true";
  }

  const pool = require("../src/config/db");
  try {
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
    const app = require("../src/app");
    const server = (production ? productionAuthOnly(app) : app).listen(5001, "127.0.0.1", () => {
      console.info("FitPod Android development API listening on http://127.0.0.1:5001");
    });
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

main().catch(() => {
  console.error("FitPod Android development API requires the approved development connection, signing key, and auth schema.");
  process.exitCode = 1;
});
