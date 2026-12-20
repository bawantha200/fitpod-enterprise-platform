const isolation = require("./trackBIsolation.cjs");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createHmac } = require("node:crypto");
const { createRequire } = require("node:module");
const { before, test } = require("node:test");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = require("../src/app");
const { createAuthRouter } = require("../src/modules/customer-identity/routes/authRoutes");
const customerAuth = require("../src/modules/customer-identity/middleware/customerAuth");
const { developmentListener, tunnelAuthOnly } = require("../scripts/start-android-dev.cjs");
const { readTestDatabase } = require("../scripts/android-dev-test-database.cjs");
const { createDirectSocialIdentityVerifier } = require("../src/modules/customer-identity/services/directSocialIdentityVerifier");
const {
  createDirectSocialLogin, createInMemorySocialReplayGuard, createIsolatedDirectSocial,
} = require("../src/modules/customer-identity/services/directSocialLogin");
const { createDirectSocialIdentityRepository } = require("../src/modules/customer-identity/repositories/directSocialIdentityRepository");

const epoch = 1_800_000_000;
const now = () => epoch * 1000;
const env = {
  DIRECT_SOCIAL_AUTH_ENABLED: "true",
  GOOGLE_CLIENT_IDS: "fitpod-test-client, fitpod-other-test-client",
  FACEBOOK_APP_ID: "123456",
  FACEBOOK_APP_SECRET: "synthetic-app-secret",
  FACEBOOK_GRAPH_API_VERSION: "v0.0", // Synthetic path queried only through the transport double.
};
const googleClaims = {
  iss: "https://accounts.google.com", aud: "fitpod-test-client", sub: "google-subject",
  nonce: "G".repeat(43), iat: epoch - 10, exp: epoch + 100,
  email: "Test@gmail.com", email_verified: true, name: "Test Customer",
  picture: "https://images.example.test/avatar",
};
const facebookData = {
  is_valid: true, type: "USER", app_id: env.FACEBOOK_APP_ID, user_id: "98765",
  expires_at: epoch + 100, data_access_expires_at: epoch + 200, issued_at: epoch - 5,
};
const user = {
  id: "fitpod-user", name: "Test Customer", email: "test@example.test", user_type: "CUSTOMER",
  account_status: "ACTIVE", deleted_at: null,
};
const profile = { id: "fitpod-profile", phone: null, height: null, weight: null };
let jose, signingKey, wrongKey, publicJwk;

before(async () => {
  jose = await import("jose");
  const keys = await jose.generateKeyPair("RS256", { extractable: true });
  signingKey = keys.privateKey;
  publicJwk = { ...await jose.exportJWK(keys.publicKey), kid: "synthetic-key", alg: "RS256" };
  wrongKey = (await jose.generateKeyPair("RS256")).privateKey;
});

function signGoogle(changes = {}, key = signingKey) {
  return new jose.SignJWT({ ...googleClaims, ...changes })
    .setProtectedHeader({ alg: "RS256", kid: publicJwk.kid }).sign(key);
}

function mockTransport({ data = facebookData, facebookProfile = { id: data.user_id, email: "fb@example.test" } } = {}) {
  return async (input, options) => {
    const url = new URL(input);
    if (url.href === "https://www.googleapis.com/oauth2/v3/certs") {
      return Response.json({ keys: [publicJwk] });
    }
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(url.searchParams.has("access_token"), false);
    if (url.pathname === "/v0.0/debug_token") {
      assert.match(url.searchParams.get("input_token"), /^synthetic-facebook/);
      assert.equal(options.headers.Authorization, `Bearer ${env.FACEBOOK_APP_ID}|${env.FACEBOOK_APP_SECRET}`);
      return Response.json({ data });
    }
    assert.equal(url.pathname, "/v0.0/me");
    const credential = options.headers.Authorization.slice("Bearer ".length);
    assert.match(credential, /^synthetic-facebook/);
    assert.equal(url.searchParams.get("appsecret_proof"),
      createHmac("sha256", env.FACEBOOK_APP_SECRET).update(credential).digest("hex"));
    return Response.json(facebookProfile);
  };
}

function verifier(options = {}) {
  return createDirectSocialIdentityVerifier({ env, fetchImpl: mockTransport(), now, ...options });
}

async function request(target, work) {
  const server = target.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  isolation.allowPort(port);
  try {
    await work((path, body, headers = {}, method = "POST") => fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }));
  } finally {
    isolation.revokePort(port);
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test("private test ingress requires TLS and permits only the configured host and auth paths", async () => {
  const hostname = "auth-test.fitpod.example";
  const headers = { "X-Fixture-Host": `${hostname}:5001`, "X-Fixture-TLS": "true" };
  const downstream = express().use((req, res) => res.status(204).end());
  const fixture = express().use((req, _res, next) => {
    req.headers.host = req.get("X-Fixture-Host") || req.headers.host;
    req.socket.encrypted = req.get("X-Fixture-TLS") === "true";
    next();
  }).use(tunnelAuthOnly(downstream, hostname));
  await request(fixture, async send => {
    const cleartext = await send("/api/auth/facebook", undefined, {
      ...headers, "X-Fixture-TLS": "false", "X-Forwarded-Proto": "https",
    });
    assert.equal(cleartext.status, 403);
    assert.equal(cleartext.headers.get("cache-control"), "no-store");
    for (const path of ["/api/auth/facebook", "/api/auth/facebook/link", "/api/auth/google",
      "/api/auth/google/nonce", "/api/auth/google/link", "/api/auth/login", "/api/auth/logout"]) {
      assert.equal((await send(path, undefined, headers)).status, 204, path);
    }
    for (const path of ["/", "/api/auth/me"]) {
      assert.equal((await send(path, undefined, headers, "GET")).status, 204, path);
    }
    for (const path of ["/api/auth/register", "/api/bookings", "/api/wallet/payhere/notify",
      "/api/admin", "/api/auth/facebook/link/anything"]) {
      assert.equal((await send(path, undefined, headers)).status, 403, path);
    }
    assert.equal((await send("/api/health", undefined, headers, "GET")).status, 403);
    assert.equal((await send("/api/auth/facebook", undefined, headers, "GET")).status, 403);
    assert.equal((await send("/api/auth/facebook", undefined, { ...headers, "X-Fixture-Host": "other.example:5001" })).status, 403);
  });
});

test("Android HTTPS test database never falls back to, aliases, or redirects to the primary target", () => {
  const primary = "postgresql://fixture:fixture@ep-primary-pooler.us-east-1.aws.neon.tech/fitpod";
  const testUrl = "postgresql://fixture:fixture@ep-test.us-east-1.aws.neon.tech/fitpod?sslmode=require";
  const config = { DATABASE_URL: primary, TEST_DATABASE_URL: testUrl,
    DATABASE_NEON_BRANCH_ID: "br-primary", TEST_DATABASE_NEON_BRANCH_ID: "br-test" };
  assert.throws(() => readTestDatabase({ DATABASE_URL: primary }), /TEST_DATABASE_URL is required/);
  assert.throws(() => readTestDatabase({ ...config, TEST_DATABASE_URL: primary.replace("-pooler", "") }), /isolated Neon/);
  assert.throws(() => readTestDatabase({ ...config, TEST_DATABASE_URL: testUrl + "&options=endpoint%3Dep-primary" }), /isolated Neon/);
  assert.throws(() => readTestDatabase({ ...config, TEST_DATABASE_NEON_BRANCH_ID: "br-primary" }), /distinct Neon/);
  const target = readTestDatabase(config);
  assert.equal(new URL(target.options.connectionString).hostname, "ep-test.us-east-1.aws.neon.tech");
  assert.equal(target.endpoint, "ep-test");
  assert.deepEqual(target.options.ssl, { rejectUnauthorized: true });
  assert.equal(target.expectedBranch, "br-test");
  assert.equal(config.DATABASE_URL, primary);
});

test("the private tunnel bind leaves the normal Android loopback listener available", () => {
  const env = {
    FITPOD_ANDROID_DEV_TUNNEL_BIND_HOST: "192.168.243.34",
    FITPOD_ANDROID_DEV_TUNNEL_TLS_CERT_FILE: "synthetic-certificate.pem",
  };
  assert.deepEqual(developmentListener(false, env), { host: "127.0.0.1", tls: null });
  assert.throws(() => developmentListener(true, env), /certificate and key together/);
  delete env.FITPOD_ANDROID_DEV_TUNNEL_TLS_CERT_FILE;
  assert.throws(() => developmentListener(true, env), /LAN access requires TLS/);
});

function repositoryFixture({ mapped = null, owners = [], canProvision = true } = {}) {
  const events = [];
  const repository = {
    async withIdentityTransaction(identity, email, resolve) {
      events.push(["begin", identity.provider, identity.subject, email]);
      const result = await resolve({
        findDirectCustomer: async () => mapped,
        findCanonicalEmailOwners: async () => owners,
        assertProvisioningReady() { assert.equal(canProvision, true); },
        async provisionDirectCustomer(details) {
          events.push(["provision", details]);
          return { user: { ...user, name: details.name, email: details.email }, profile };
        },
      });
      events.push(["commit"]);
      return result;
    },
  };
  return { repository, events };
}

test("isolation blocks application config, background jobs, raw pg and external transport", async () => {
  assert.equal(process.env.DATABASE_URL, undefined);
  assert.equal(app.locals.sharedStaffPortalMounted, false);
  assert.throws(() => require("../src/server"), /Track B isolation blocked/);
  for (const dependency of ["dotenv", "node-cron", "pg"]) {
    assert.throws(() => require(dependency), /Track B isolation blocked/);
  }
  const requireFromStaffPortal = createRequire(require.resolve("../src/config/sharedStaffPortal"));
  const { Pool } = requireFromStaffPortal("pg");
  assert.throws(() => new Pool(), /Track B isolation blocked/);
  assert.throws(() => process.loadEnvFile(), /Track B isolation blocked/);
  assert.throws(() => require("../src/shared/db/db").connect(), /Track B isolation blocked/);
  assert.throws(() => require("node:net").connect({ host: "192.0.2.1", port: 5432 }), /Track B isolation blocked/);
  await assert.rejects(fetch("https://provider.example.test"), /Track B isolation blocked/);
});

test("isolated composition requires explicit opt-in and credential requests use JSON", async () => {
  const repository = { withIdentityTransaction: () => assert.fail("Unexpected identity lookup") };
  const fetchImpl = () => assert.fail("Unexpected provider lookup");
  assert.throws(() => createIsolatedDirectSocial({ env }), TypeError);
  const direct = createIsolatedDirectSocial({ env: {}, fetchImpl, repository, now });
  const disabledApp = express().use("/api/auth", createAuthRouter(direct));
  await request(disabledApp, async post => {
    const response = await post("/api/auth/google/nonce");
    assert.equal(response.status, 503);
    assert.equal((await response.json()).data.code, "DIRECT_SOCIAL_AUTH_DISABLED");
  });
  const active = createIsolatedDirectSocial({ env, fetchImpl, repository, now });
  const activeApp = express().use(express.json()).use("/api/auth", createAuthRouter(active));
  await request(activeApp, async post => {
    const form = await post("/api/auth/facebook", "accessToken=synthetic-token", { "Content-Type": "application/x-www-form-urlencoded" });
    assert.equal(form.status, 415);
    const identityOnly = await post("/api/auth/google", { sub: "spoofed", email: "test@example.test" });
    assert.equal(identityOnly.status, 400);
  });
});

test("the retired Google session exchange route returns 404", async () => {
  const routerApp = express().use("/api/auth", createAuthRouter());
  await request(routerApp, async post => {
    const response = await post("/api/auth/google/session-exchange", {});
    assert.equal(response.status, 404);
  });
});

test("normal application keeps both providers disabled by default and omits authentication credentials from logs", async t => {
  const logs = t.mock.method(console, "log", () => {});
  await request(app, async post => {
    try {
      for (const path of ["google", "google/nonce", "facebook", "google/link", "FACEBOOK/link/"]) {
        const body = path === "FACEBOOK/link/" ? {
          accessToken: "synthetic-private-facebook-token", password: "synthetic-private-password",
        } : undefined;
        const response = await post(`/api/auth/${path}`, body);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal((await response.json()).data.code, "DIRECT_SOCIAL_AUTH_DISABLED");
      }
      const malformed = await post("/api/auth/GOOGLE/", '{"idToken": synthetic-sensitive-fragment');
      assert.equal(malformed.status, 400);
      assert.doesNotMatch(await malformed.text(), /synthetic-sensitive-fragment/);
      const large = await post("/api/auth/facebook", { accessToken: "x".repeat(41 * 1024) });
      assert.equal(large.status, 413);
      const compressed = await post("/api/auth/google", "does-not-need-to-be-decoded", { "Content-Encoding": "gzip" });
      assert.equal(compressed.status, 415);
      for (let count = 0; count < 2; count++) {
        assert.equal((await post("/api/auth/facebook", "malformed-json")).status, 400);
      }
      const limited = await post("/api/auth/facebook", "malformed-json");
      assert.equal(limited.status, 429);
      assert.equal(limited.headers.get("cache-control"), "no-store");
    } finally {
      delete process.env.DIRECT_SOCIAL_AUTH_ENABLED;
    }
  });
  const output = JSON.stringify(logs.mock.calls.map(call => call.arguments));
  assert.match(output, /Authentication request body omitted/);
  assert.doesNotMatch(output, /synthetic-private-/);
});

test("Facebook routes require TLS or HTTPS from an explicitly trusted reverse proxy", async () => {
  const previousTrust = app.get("trust proxy");
  process.env.DIRECT_SOCIAL_AUTH_ENABLED = "true";
  app.set("trust proxy", false);
  try {
    await request(app, async post => {
      for (const path of ["/api/auth/facebook", "/api/auth/FACEBOOK/link/"]) {
        const response = await post(path, { accessToken: "synthetic-facebook" }, { "X-Forwarded-Proto": "https" });
        assert.equal(response.status, 403);
        assert.equal((await response.json()).data.code, "FACEBOOK_HTTPS_REQUIRED");
      }
      app.set("trust proxy", ip => ip === "127.0.0.1");
      const forwarded = { "Content-Type": "text/plain", "X-Forwarded-For": "198.51.100.17" };
      const ambiguous = await post("/api/auth/facebook", "synthetic", { ...forwarded, "X-Forwarded-Proto": "https, http" });
      assert.equal(ambiguous.status, 403);
      const secure = await post("/api/auth/facebook", "synthetic", { ...forwarded, "X-Forwarded-Proto": "https" });
      assert.equal(secure.status, 415);
    });
  } finally {
    app.set("trust proxy", previousTrust);
    delete process.env.DIRECT_SOCIAL_AUTH_ENABLED;
  }
});

test("shared replay adapter sends only digests and claims the challenge and credential in one statement", async () => {
  const { createDirectSocialReplayRepository } = require("../src/modules/customer-identity/repositories/directSocialReplayRepository");
  const calls = [];
  const pool = { async query(sql, args) {
    calls.push({ sql, args });
    return { rowCount: 1, rows: [{ allowed: true }] };
  } };
  const repository = createDirectSocialReplayRepository(pool);
  const { nonce, nonceProof } = await repository.issueGoogleNonce();
  const attempt = { provider: "GOOGLE", nonceProof, credentialHash: "a".repeat(64) };
  assert.equal(await repository.canVerify(attempt), true);
  assert.equal(await repository.consume({ ...attempt, nonce, expiresAt: Date.now() + 10_000 }), true);
  assert.equal(calls.length, 3);
  assert.match(calls[2].sql, /DELETE FROM public\.direct_social_google_challenges/);
  assert.match(calls[2].sql, /ON CONFLICT \(provider, credential_hash\) DO NOTHING/);
  assert.equal(calls[0].args[0], calls[2].args[3]);
  assert.equal(calls[0].args[1], calls[2].args[4]);
  assert.ok(!JSON.stringify(calls).includes(nonce));
  assert.ok(!JSON.stringify(calls).includes(nonceProof));
});

test("database options prevent URI parameters from overriding certificate validation", () => {
  const { databasePoolOptions } = require("../src/shared/db/databasePoolOptions");
  const options = databasePoolOptions("postgres://test:test@fixture.invalid/fitpod_db?sslmode=disable&sslrootcert=untrusted");
  assert.deepEqual(options.ssl, { rejectUnauthorized: true });
  assert.equal(new URL(options.connectionString).search, "");
  assert.throws(() => databasePoolOptions("postgres://test:test@fixture.invalid/fitpod_db?host=other.invalid"));
});

test("explicit linking uses the authenticated account and does not create a session", async () => {
  const subject = "linked-test-user";
  const identity = { provider: "FACEBOOK", issuer: "123456", subject, verified: true, expiresAt: epoch * 1000 + 1000 };
  const link = { userId: user.id, password: "test-password" };
  const login = createDirectSocialLogin({
    verifier: { verifyFacebook: async () => identity },
    replayGuard: { canVerify: async () => true, consume: async () => true },
    issueSession: () => assert.fail("Linking must keep the current session."),
    repository: { async withIdentityTransaction(_identity, _email, resolve) {
      return resolve({
        findDirectCustomer: async () => null,
        linkDirectCustomer(input, mapped) {
          assert.deepEqual(input, link);
          assert.equal(mapped, null);
          return { user, profile };
        },
      });
    } },
  });
  assert.deepEqual(await login("FACEBOOK", { accessToken: "synthetic-access-token" }, link), { linked: true });
});

test("isolated Express flow verifies Google and Facebook, issues customer JWTs and rejects replay", async () => {
  const { repository, events } = repositoryFixture({ mapped: { user, profile } });
  const router = createAuthRouter(createIsolatedDirectSocial({ env, fetchImpl: mockTransport(), repository, now }));
  const isolatedApp = express().use(express.json()).use("/api/auth", router);
  await request(isolatedApp, async post => {
    const start = await post("/api/auth/google/nonce");
    assert.equal(start.status, 200);
    const { data: { nonce, nonceProof } } = await start.json();
    assert.match(nonce, /^[A-Za-z0-9_-]{43}$/);
    assert.match(nonceProof, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(nonce, nonceProof);
    const makeGoogleBody = async changes => ({ idToken: await signGoogle({ nonce, ...changes }), nonceProof });
    const unknown = await post("/api/auth/google", await makeGoogleBody({ nonce: "X".repeat(43) }));
    assert.equal((await unknown.json()).data.code, "INVALID_OR_REPLAYED_CREDENTIAL");
    assert.deepEqual(events, []);
    const googleBody = await makeGoogleBody({});
    const stolen = await post("/api/auth/google", { idToken: googleBody.idToken, nonceProof: nonce });
    assert.equal((await stolen.json()).data.code, "INVALID_OR_REPLAYED_CREDENTIAL");
    const facebookBody = { accessToken: "synthetic-facebook-success", id: "client-claimed-id" };
    for (const [path, body] of [["google", googleBody], ["facebook", facebookBody]]) {
      const response = await post(`/api/auth/${path}`, body);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const result = await response.json();
      const { token, user: sessionUser } = result.data;
      assert.equal(result.success, true);
      assert.deepEqual(sessionUser, { id: user.id, email: user.email, name: user.name, userType: "CUSTOMER", profile });
      const claims = jwt.verify(token, process.env.JWT_SECRET);
      assert.equal(claims.userType, "CUSTOMER");
      assert.equal(claims.role, null);
      assert.equal(claims.userId, user.id);
      assert.equal(claims.exp - claims.iat, 7 * 86400);
      assert.equal(events.at(-1)[0], "commit");
      const replayed = await post(`/api/auth/${path}`, body);
      assert.equal(replayed.status, 401);
      assert.equal((await replayed.json()).data.code, "INVALID_OR_REPLAYED_CREDENTIAL");
    }
    const anotherTokenWithUsedNonce = await post("/api/auth/google", await makeGoogleBody({ jti: "second-token" }));
    assert.equal(anotherTokenWithUsedNonce.status, 401);
    assert.deepEqual(events, [
      ["begin", "GOOGLE", googleClaims.sub, "test@gmail.com"], ["commit"],
      ["begin", "FACEBOOK", facebookData.user_id, "fb@example.test"], ["commit"],
    ]);
  });
});

test("Google verifies signature, issuer, audience, authorized party, time, subject and nonce", async () => {
  const google = verifier();
  const positive = await google.verifyGoogle(await signGoogle({ aud: [googleClaims.aud, "fitpod-other-test-client"], azp: googleClaims.aud }));
  assert.equal(positive.subject, googleClaims.sub);
  assert.equal(positive.emailEvidence, "google-authoritative");
  for (const changes of [
    { iss: "https://issuer.example.test" }, { aud: "other-client" }, { azp: "other-client" },
    { aud: [googleClaims.aud, "other-client"], azp: googleClaims.aud },
    { aud: [googleClaims.aud, "fitpod-other-test-client"] }, { exp: epoch },
    { iat: epoch + 1 }, { iat: epoch - 601 }, { nbf: epoch + 1 },
    { sub: undefined }, { sub: " " }, { nonce: undefined }, { nonce: "bad" },
  ]) {
    await assert.rejects(google.verifyGoogle(await signGoogle(changes)), { code: "INVALID_PROVIDER_CREDENTIAL" });
  }
  await assert.rejects(google.verifyGoogle(await signGoogle({}, wrongKey)), { code: "INVALID_PROVIDER_CREDENTIAL" });
  await assert.rejects(google.verifyGoogle("unsigned.synthetic.token"), { code: "INVALID_PROVIDER_CREDENTIAL" });
  for (const [claims, evidence] of [
    [{ email: undefined }, "missing"], [{ email_verified: "true" }, "unverified"],
    [{ email: "customer@example.test" }, "google-verified"],
    [{ email: "customer@example.test", hd: "example.test" }, "google-authoritative"],
    [{ email: "customer@example.test", hd: "another.example.test" }, "google-verified"],
    [{ email: "customer@example.test", hd: " example.test " }, "google-verified"],
    [{ email: "customer@example.test", hd: "EXAMPLE.TEST" }, "google-authoritative"],
    [{ email: "customer@example.test", hd: "example.test", email_verified: false }, "unverified"],
  ]) {
    assert.equal((await google.verifyGoogle(await signGoogle(claims))).emailEvidence, evidence);
  }
});

test("Facebook validates application, user type, token and data expiry, and profile subject", async () => {
  for (const change of [
    { app_id: "999" }, { is_valid: false }, { expires_at: epoch }, { expires_at: undefined },
    { data_access_expires_at: epoch }, { issued_at: epoch + 1 }, { type: "APP" },
    { user_id: undefined }, { user_id: "x" }, { error: { message: "synthetic-secret" } },
  ]) {
    const facebook = verifier({ fetchImpl: mockTransport({ data: { ...facebookData, ...change } }) });
    await assert.rejects(facebook.verifyFacebook("synthetic-facebook"), { code: "INVALID_PROVIDER_CREDENTIAL" });
  }
  const withProfile = facebookProfile => verifier({ fetchImpl: mockTransport({ facebookProfile }) });
  await assert.rejects(withProfile({ id: "999" }).verifyFacebook("synthetic-facebook"), { code: "INVALID_PROVIDER_CREDENTIAL" });
  const missing = await withProfile({ id: facebookData.user_id }).verifyFacebook("synthetic-facebook");
  assert.equal(missing.email, null);
  assert.equal(missing.emailEvidence, "missing");
  assert.equal((await verifier().verifyFacebook("synthetic-facebook")).emailEvidence, "unverified");
  await assert.rejects(verifier({ env: { ...env, FACEBOOK_GRAPH_API_VERSION: "" } })
    .verifyFacebook("synthetic-facebook"), { code: "PROVIDER_NOT_CONFIGURED" });
});

function loginFixture({ identity = {}, repository, clock = now, issueSession, verifyFacebook } = {}) {
  const replayGuard = createInMemorySocialReplayGuard({ now: clock });
  const { nonce, nonceProof } = replayGuard.issueGoogleNonce();
  const googleIdentity = {
    verified: true, provider: "GOOGLE", issuer: googleClaims.iss, subject: googleClaims.sub,
    email: " Test@gmail.com ", emailEvidence: "google-authoritative", displayName: user.name,
    expiresAt: now() + 100000, nonce, ...identity,
  };
  const login = createDirectSocialLogin({
    verifier: { verifyGoogle: async () => googleIdentity, verifyFacebook },
    repository, replayGuard, issueSession, createPasswordHash: async () => "synthetic-password-hash",
  });
  return (provider, credentials) => login(provider, { ...credentials, nonceProof });
}

test("challenge proofs are process-local, bounded, paired with their nonce and single-use", () => {
  const guard = createInMemorySocialReplayGuard({ now, capacity: 2 });
  const otherInstance = createInMemorySocialReplayGuard({ now });
  const first = guard.issueGoogleNonce();
  const second = guard.issueGoogleNonce();
  const attempt = { provider: "GOOGLE", credentialHash: "synthetic", expiresAt: now() + 1000 };
  assert.throws(() => guard.issueGoogleNonce(), { code: "PROVIDER_UNAVAILABLE" });
  assert.equal(otherInstance.canVerify({ ...attempt, ...first }), false);
  assert.equal(guard.consume({ ...attempt, nonce: first.nonce, nonceProof: second.nonceProof }), false);
  assert.equal(guard.consume({ ...attempt, ...first }), true);
  assert.equal(guard.consume({ ...attempt, ...first }), false);
  assert.equal(guard.canVerify({ ...attempt, ...first }), false);
});

test("Facebook rejects Limited Login, non-JSON Graph replies and expiry during profile lookup", async () => {
  const noTransport = () => assert.fail("Limited Login must not reach Graph");
  await assert.rejects(verifier({ fetchImpl: noTransport }).verifyFacebook("aaa.bbb.ccc"), {
    code: "INVALID_PROVIDER_CREDENTIAL",
  });
  await assert.rejects(verifier({ fetchImpl: async () => new Response('<html>synthetic</html>') })
    .verifyFacebook("synthetic-facebook"), { code: "PROVIDER_UNAVAILABLE" });
  let clock = now();
  const transport = mockTransport();
  const facebook = verifier({ now: () => clock, fetchImpl: (url, options) => {
    if (url.pathname.endsWith("/me")) clock += 100000;
    return transport(url, options);
  } });
  await assert.rejects(facebook.verifyFacebook("synthetic-facebook"), { code: "INVALID_PROVIDER_CREDENTIAL" });
});

test("verification workload is bounded and rejects duplicate in-flight credentials before provider calls", async () => {
  let finish;
  const provider = new Promise(resolve => { finish = resolve; });
  let calls = 0;
  const login = createDirectSocialLogin({
    verifier: { verifyFacebook: () => { calls++; return provider; } },
    repository: { withIdentityTransaction: () => assert.fail("Unexpected identity lookup") },
    replayGuard: createInMemorySocialReplayGuard({ now }),
  });
  const pending = Array.from({ length: 16 }, (_, index) =>
    assert.rejects(login("FACEBOOK", { accessToken: `synthetic-facebook-${index}` }), { code: "INVALID_PROVIDER_CREDENTIAL" }));
  try {
    await assert.rejects(login("FACEBOOK", { accessToken: "synthetic-facebook-0" }), { code: "INVALID_OR_REPLAYED_CREDENTIAL" });
    await assert.rejects(login("FACEBOOK", { accessToken: "synthetic-facebook-overflow" }), { code: "PROVIDER_UNAVAILABLE" });
    assert.equal(calls, 16);
  } finally {
    finish(null);
    await Promise.all(pending);
  }
  await assert.rejects(login("FACEBOOK", { accessToken: "synthetic-facebook-retry" }), { code: "INVALID_PROVIDER_CREDENTIAL" });
  assert.equal(calls, 17);
});

test("existing eligible provider mappings work without usable email and never provision", async () => {
  for (const identity of [{ email: null, emailEvidence: "missing" }, { emailEvidence: "unverified" }]) {
    const { repository, events } = repositoryFixture({ mapped: { user, profile }, owners: [{}, {}] });
    const login = loginFixture({ identity, repository, issueSession: () => {
      assert.equal(events.at(-1)[0], "commit");
      return "session-issued";
    } });
    assert.equal(await login("GOOGLE", { idToken: "synthetic-token" }), "session-issued");
    assert.equal(events.length, 2);
  }
});

test("unmapped accounts fail closed on email matches, collisions, missing or unverified evidence", async () => {
  const cases = [
    [{}, [{}], "ACCOUNT_LINKING_REQUIRED"],
    [{ emailEvidence: "unverified" }, [{}], "ACCOUNT_LINKING_REQUIRED"],
    [{}, [{}, {}], "ACCOUNT_EMAIL_CONFLICT"],
    [{ email: null }, [], "PROVIDER_PROFILE_INCOMPLETE"],
    [{ emailEvidence: "unverified" }, [], "PROVIDER_PROFILE_INCOMPLETE"],
    [{ emailEvidence: "google-verified" }, [], "PROVIDER_PROFILE_INCOMPLETE"],
    [{ displayName: null }, [], "PROVIDER_PROFILE_INCOMPLETE"],
  ];
  for (const [identity, owners, code] of cases) {
    const { repository, events } = repositoryFixture({ owners });
    const login = loginFixture({ identity, repository, issueSession: () => assert.fail("Unexpected session") });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code });
    assert.deepEqual(events.map(event => event[0]), ["begin"]);
  }
  const facebook = loginFixture({
    repository: repositoryFixture().repository,
    verifyFacebook: credential => verifier().verifyFacebook(credential),
    issueSession: () => assert.fail("Unexpected session"),
  });
  await assert.rejects(facebook("FACEBOOK", { accessToken: "synthetic-facebook" }), {
    code: "PROVIDER_PROFILE_INCOMPLETE",
  });
});

test("disabled, suspended, deleted, staff, admin and profile-less accounts get no session", async () => {
  for (const [change, customerProfile, code] of [
    [{ account_status: "DISABLED" }, profile, "ACCOUNT_INACTIVE"],
    [{ account_status: "SUSPENDED" }, profile, "ACCOUNT_INACTIVE"],
    [{ deleted_at: "2026-01-01" }, profile, "ACCOUNT_INACTIVE"],
    [{ user_type: "STAFF" }, profile, "CUSTOMER_ACCOUNT_REQUIRED"],
    [{ user_type: "ADMIN" }, profile, "CUSTOMER_ACCOUNT_REQUIRED"],
    [{}, null, "CUSTOMER_ACCOUNT_REQUIRED"],
  ]) {
    const { repository } = repositoryFixture({ mapped: { user: { ...user, ...change }, profile: customerProfile } });
    const login = loginFixture({ repository, issueSession: () => assert.fail("Unexpected session") });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code });
  }
});

test("unverified proof, invalid subject, and an expired nonce never start identity resolution", async () => {
  const repository = { withIdentityTransaction: () => assert.fail("Unexpected identity lookup") };
  for (const identity of [{ verified: false }, { subject: " " }, { provider: "FACEBOOK" }, { issuer: null }]) {
    const login = loginFixture({ identity, repository });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: "INVALID_PROVIDER_CREDENTIAL" });
  }
  let clock = now();
  const login = loginFixture({ clock: () => clock, identity: { expiresAt: clock + 600000 }, repository });
  clock += 300000;
  await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: "INVALID_OR_REPLAYED_CREDENTIAL" });
});

function sqlFixture({ mappings = [], users = [user], profiles = [profile], owners = [], fault = {}, rollbackFails = false } = {}) {
  const statements = [];
  const failure = new Error("Synthetic DB failure");
  const client = {
    async query(sql, params = []) {
      statements.push([sql.split(/\s+/).filter(Boolean).join(" "), params]);
      const failCode = Object.entries(fault).find(([prefix]) => sql.startsWith(prefix))?.[1];
      if (failCode) throw Object.assign(failure, { code: failCode });
      if (sql === "ROLLBACK" && rollbackFails) throw new Error("Synthetic rollback failure");
      if (sql.includes("FROM public.user_auth_providers")) return { rows: mappings };
      if (sql.includes("FROM public.customer_profiles")) return { rows: profiles };
      if (sql.includes("lower(btrim(email))")) return { rows: owners };
      if (sql.includes("FROM public.users")) return { rows: users };
      if (sql.startsWith("INSERT INTO public.users")) return { rows: [{ ...user, email: params[1] }] };
      if (sql.startsWith("INSERT INTO public.customer_profiles")) return { rows: [profile] };
      if (sql.startsWith("INSERT INTO public.wallets")) return { rowCount: 1 };
      if (sql.startsWith("INSERT INTO public.user_auth_providers")) return { rows: [{ id: "mapping", user_id: user.id }] };
      assert.match(sql, /^(?:BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/);
      return { rows: [] };
    },
    release(error) { statements.push(["release", error]); },
  };
  return { pool: { connect: async () => client }, client, statements };
}

test("SQL adapter refuses historical or ambiguous mappings and missing provisioning prerequisites", async () => {
  for (const [options, expected] of [
    [{ mappings: [{ id: "mapping", user_id: user.id }] }, "PROVIDER_PROVENANCE_UNVERIFIED"],
    [{ mappings: [{ user_id: "user-a" }, { user_id: "user-b" }] }, "PROVIDER_IDENTITY_CONFLICT"],
    [{}, "CUSTOMER_PROVISIONING_UNAVAILABLE"],
  ]) {
    const { pool, statements } = sqlFixture(options);
    const repository = createDirectSocialIdentityRepository({ pool });
    const login = loginFixture({ repository, issueSession: () => assert.fail("Unexpected session") });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: expected });
    assert.deepEqual(statements.slice(1, 3).map(([, params]) => params[0]), ["email:test@gmail.com", "provider:GOOGLE:google-subject"]);
    assert.equal(statements.at(-2)[0], "ROLLBACK");
    assert.equal(statements.some(([sql]) => sql.startsWith("INSERT")), false);
  }
});

test("SQL adapter reads a proven mapping for its existing FitPod user without writing", async () => {
  const mapping = { id: "proven-mapping", user_id: user.id };
  const { pool, client, statements } = sqlFixture({ mappings: [mapping] });
  const repository = createDirectSocialIdentityRepository({
    pool,
    isDirectMapping: async (transaction, row, identity) => {
      assert.equal(transaction, client);
      assert.equal(row, mapping);
      assert.equal(identity.issuer, googleClaims.iss);
      assert.equal(identity.subject, googleClaims.sub);
      return true;
    },
  });
  const login = loginFixture({ repository });
  const session = await login("GOOGLE", { idToken: "synthetic-token" });
  assert.equal(session.user.id, mapping.user_id);
  assert.equal(session.user.profile.id, profile.id);
  assert.deepEqual(statements.find(([sql]) => sql.includes("FROM public.user_auth_providers"))[1],
    ["GOOGLE", googleClaims.sub]);
  assert.equal(statements.filter(([sql]) => sql.startsWith("INSERT") || sql.includes("lower(btrim(email))")).length, 0);
  assert.equal(statements.at(-2)[0], "COMMIT");
});

test("SQL adapter creates a new customer with shared provisioning and commits provenance before session", async () => {
  const { pool, client, statements } = sqlFixture();
  let provenance;
  const repository = createDirectSocialIdentityRepository({
    pool, canonicalUniquenessVerified: true,
    recordDirectMapping: async (transaction, mapping, identity) => {
      assert.equal(transaction, client);
      assert.equal(mapping.user_id, user.id);
      provenance = [mapping.id, identity.issuer, identity.subject];
      return true;
    },
    isDirectMapping: async (transaction, mapping, identity) => {
      assert.equal(transaction, client);
      assert.deepEqual(provenance, [mapping.id, identity.issuer, identity.subject]);
      return true;
    },
  });
  const login = loginFixture({ repository, issueSession: (created, customerProfile) => {
    assert.equal(statements.at(-2)[0], "COMMIT");
    assert.equal(created.email, "test@gmail.com");
    assert.equal(customerProfile.id, profile.id);
    return "session-issued";
  } });
  assert.equal(await login("GOOGLE", { idToken: "synthetic-token" }), "session-issued");
  const writes = statements.filter(([sql]) => sql.startsWith("INSERT"));
  assert.deepEqual(writes.map(([sql]) => sql.split(" ")[2]), [
    "public.users", "public.customer_profiles", "public.wallets", "public.user_auth_providers",
  ]);
  assert.deepEqual(writes.map(([, params]) => params), [
    [user.name, "test@gmail.com", "synthetic-password-hash", "CUSTOMER", "ACTIVE"],
    [user.id, null], [profile.id], [user.id, "GOOGLE", googleClaims.sub],
  ]);
});

test("transaction conflicts and commit failures roll back without issuing a session", async () => {
  for (const [fault, expected] of [
    [{ "INSERT INTO public.user_auth_providers": "23505" }, "PROVIDER_IDENTITY_CONFLICT"],
    [{ COMMIT: "40001" }, "PROVIDER_IDENTITY_CONFLICT"],
    [{ COMMIT: "40P01" }, "PROVIDER_IDENTITY_CONFLICT"],
    [{ COMMIT: "08006" }, "08006"],
  ]) {
    const { pool, statements } = sqlFixture({ fault, rollbackFails: expected === "08006" });
    const repository = createDirectSocialIdentityRepository({
      pool, canonicalUniquenessVerified: true, recordDirectMapping: async () => true, isDirectMapping: async () => true,
    });
    const login = loginFixture({ repository, issueSession: () => assert.fail("Unexpected session") });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: expected });
    assert.equal(statements.at(-2)[0], "ROLLBACK");
    if (expected === "08006") assert.match(statements.at(-1)[1].message, /rollback failure/);
  }
});

test("concurrent attempts to provision the same email have one winner and one safe conflict", async () => {
  const clients = [
    sqlFixture(),
    sqlFixture({ fault: { "INSERT INTO public.users": "23505" } }),
  ];
  let connected = 0;
  let bothConnected;
  const barrier = new Promise(resolve => { bothConnected = resolve; });
  const repository = createDirectSocialIdentityRepository({
    pool: {
      async connect() {
        const fixture = clients[connected++];
        if (connected === clients.length) bothConnected();
        await barrier;
        return fixture.client;
      },
    },
    canonicalUniquenessVerified: true, recordDirectMapping: async () => true, isDirectMapping: async () => true,
  });
  let sessions = 0;
  const login = {
    first: loginFixture({ repository, issueSession: () => ++sessions }),
    second: loginFixture({ identity: { subject: "another-provider-subject" }, repository, issueSession: () => ++sessions }),
  };
  const [first, second] = await Promise.allSettled([
    login.first("GOOGLE", { idToken: "synthetic-token-one" }),
    login.second("GOOGLE", { idToken: "synthetic-token-two" }),
  ]);
  assert.equal(first.status, "fulfilled");
  assert.equal(second.status, "rejected");
  assert.equal(second.reason.code, "PROVIDER_IDENTITY_CONFLICT");
  assert.equal(sessions, 1);
  assert.equal(clients[0].statements.at(-2)[0], "COMMIT");
  assert.equal(clients[1].statements.at(-2)[0], "ROLLBACK");
});

test("concurrent use of a single credential reaches identity resolution only once", async () => {
  const { repository, events } = repositoryFixture({ mapped: { user, profile } });
  const login = loginFixture({ repository });
  const outcomes = await Promise.allSettled([
    login("GOOGLE", { idToken: "synthetic-token" }), login("GOOGLE", { idToken: "synthetic-token" }),
  ]);
  assert.equal(outcomes.filter(outcome => outcome.status === "fulfilled").length, 1);
  assert.equal(outcomes.find(outcome => outcome.status === "rejected").reason.code, "INVALID_OR_REPLAYED_CREDENTIAL");
  assert.deepEqual(events.map(event => event[0]), ["begin", "commit"]);
});

test("existing password registration, login and customer authorization keep their contracts", async () => {
  const password = "synthetic-customer-password";
  const registration = sqlFixture();
  const passwordHash = await bcrypt.hash(password, 4);
  const fakePool = {
    connect: registration.pool.connect,
    async query(sql, params) {
      if (sql.includes("password_hash")) {
        assert.deepEqual(params, [user.email]);
        return { rows: [{ ...user, password_hash: passwordHash }] };
      }
      if (sql.includes("revoked_auth_sessions")) return { rowCount: 0 };
      if (sql.includes("JOIN customer_profiles")) {
        assert.deepEqual(params, [user.id]);
        return { rowCount: 1, rows: [{ id: user.id }] };
      }
      assert.match(sql, /FROM customer_profiles/);
      return { rows: [profile] };
    },
  };
  // Registration's existing duplicate-email check is separate from the social SQL adapter.
  const registrationQuery = registration.client.query;
  registration.client.query = async (sql, params) => sql.includes("WHERE LOWER(email)")
    ? { rows: [] }
    : registrationQuery(sql, params);
  isolation.setFakePool(fakePool);
  try {
    const authApp = express().use(express.json()).use("/api/auth", createAuthRouter());
    authApp.post("/customer", customerAuth, (req, res) => res.json(req.user));
    await request(authApp, async post => {
      const registered = await post("/api/auth/register", { name: user.name, email: user.email, password });
      assert.equal(registered.status, 201);
      const registrationPayload = (await registered.json()).data;
      assert.equal(registrationPayload.user.id, user.id);
      assert.equal(jwt.verify(registrationPayload.token, process.env.JWT_SECRET).userType, "CUSTOMER");
      assert.equal(registration.statements.at(-2)[0], "COMMIT");
      assert.deepEqual(registration.statements.find(([sql]) => sql.startsWith("INSERT INTO public.wallets"))?.[1], [profile.id]);

      const response = await post("/api/auth/login", { email: ` ${user.email.toUpperCase()} `, password });
      assert.equal(response.status, 200);
      const { token, user: loginUser } = (await response.json()).data;
      assert.deepEqual(loginUser.profile, profile);
      assert.equal(jwt.verify(token, process.env.JWT_SECRET).role, null);
      const denied = await post("/api/auth/login", { email: user.email, password: "wrong-password" });
      assert.equal(denied.status, 401);

      const social = loginFixture({ repository: repositoryFixture({ mapped: { user, profile } }).repository });
      const session = await social("GOOGLE", { idToken: "synthetic-test-token" });
      for (const bearer of [token, session.token]) {
        const customer = await post("/customer", undefined, { Authorization: `Bearer ${bearer}` });
        assert.equal(customer.status, 200);
        assert.deepEqual(await customer.json(), { id: user.id, userId: user.id });
      }
    });
  } finally {
    isolation.setFakePool({});
  }
});

test("provider transport, upstream payload and unexpected repository errors stay sanitized", async () => {
  const marker = "synthetic-secret-through-error";
  const logs = [];
  const original = Object.fromEntries(["log", "warn", "error", "info", "debug"].map(key => [key, console[key]]));
  for (const key of Object.keys(original)) console[key] = (...args) => logs.push(args);
  try {
    for (const [fetchImpl, expected, code] of [
      [async () => { throw new Error(marker); }, 503, "PROVIDER_UNAVAILABLE"],
      [async () => Response.json({ error: { message: marker } }), 401, "INVALID_PROVIDER_CREDENTIAL"],
      [mockTransport(), 500, "SOCIAL_AUTH_FAILED"],
    ]) {
      const repository = { async withIdentityTransaction() { throw new Error(marker); } };
      const router = createAuthRouter(createIsolatedDirectSocial({ env, fetchImpl, repository, now }));
      await request(express().use(express.json()).use("/api/auth", router), async post => {
        const response = await post("/api/auth/facebook", { accessToken: "synthetic-facebook-private" });
        assert.equal(response.status, expected);
        const body = await response.text();
        assert.equal(JSON.parse(body).data.code, code);
        assert.doesNotMatch(body, /synthetic-secret-through-error|synthetic-facebook-private|synthetic-app-secret/);
      });
    }
  } finally {
    Object.assign(console, original);
  }
  assert.deepEqual(logs, []);
});
