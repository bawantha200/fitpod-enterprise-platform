const isolation = require("./trackBIsolation.cjs");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createRequire } = require("node:module");
const { before, test } = require("node:test");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = require("../src/app");
const { createAuthRouter } = require("../src/modules/customer-identity/routes/authRoutes");
const customerAuth = require("../src/modules/customer-identity/middleware/customerAuth");
const { createLocalCustomerAuthApp, developmentListener, tunnelAuthOnly } = require("../scripts/start-android-dev.cjs");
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
};
const googleClaims = {
  iss: "https://accounts.google.com", aud: "fitpod-test-client", sub: "google-subject",
  nonce: "G".repeat(43), iat: epoch - 10, exp: epoch + 100,
  email: "Test@gmail.com", email_verified: true, name: "Test Customer",
  picture: "https://images.example.test/avatar",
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

function mockTransport() {
  return async input => {
    assert.equal(new URL(input).href, "https://www.googleapis.com/oauth2/v3/certs");
    return Response.json({ keys: [publicJwk] });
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

test("USB customer auth permits only loopback customer routes independently of the main application", async () => {
  const old = process.env.DIRECT_SOCIAL_AUTH_ENABLED;
  process.env.DIRECT_SOCIAL_AUTH_ENABLED = "true";
  const pool = { query: () => assert.fail("Unexpected database query") };
  const fixture = express().use((req, _res, next) => {
    req.headers.host = req.get("X-Fixture-Host") || "127.0.0.1:5001";
    next();
  }).use(createLocalCustomerAuthApp(pool));
  try {
    await request(fixture, async send => {
      const form = { "Content-Type": "text/plain" };
      assert.equal((await send("/api/auth/google", "synthetic", form)).status, 415);
      assert.equal((await send("/api/auth/google/link", "synthetic", form)).status, 401);
      assert.equal((await send("/api/admin/staff")).status, 403);
      assert.equal((await send("/api/auth/google", "synthetic", { ...form, Origin: "https://other.test" })).status, 403);
      assert.equal((await send("/api/auth/google", "synthetic", { ...form, "X-Fixture-Host": "other.test" })).status, 403);
    });
  } finally {
    if (old === undefined) delete process.env.DIRECT_SOCIAL_AUTH_ENABLED;
    else process.env.DIRECT_SOCIAL_AUTH_ENABLED = old;
  }
});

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
    const cleartext = await send("/api/auth/google", undefined, {
      ...headers, "X-Fixture-TLS": "false", "X-Forwarded-Proto": "https",
    });
    assert.equal(cleartext.status, 403);
    assert.equal(cleartext.headers.get("cache-control"), "no-store");
    for (const path of ["/api/auth/google",
      "/api/auth/google/nonce", "/api/auth/google/link", "/api/auth/login", "/api/auth/logout"]) {
      assert.equal((await send(path, undefined, headers)).status, 204, path);
    }
    for (const path of ["/", "/api/auth/me"]) {
      assert.equal((await send(path, undefined, headers, "GET")).status, 204, path);
    }
    for (const path of ["/api/auth/register", "/api/bookings", "/api/wallet/payhere/notify",
      "/api/admin", "/api/auth/google/link/anything"]) {
      assert.equal((await send(path, undefined, headers)).status, 403, path);
    }
    assert.equal((await send("/api/health", undefined, headers, "GET")).status, 403);
    assert.equal((await send("/api/auth/google", undefined, headers, "GET")).status, 403);
    assert.equal((await send("/api/auth/google", undefined, { ...headers, "X-Fixture-Host": "other.example:5001" })).status, 403);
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
    const form = await post("/api/auth/google", "idToken=synthetic-token", { "Content-Type": "application/x-www-form-urlencoded" });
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

test("retired Facebook sign-in, linking and browser callback routes are unavailable", async () => {
  const previousTrust = app.get("trust proxy");
  app.set("trust proxy", ip => ip === "127.0.0.1");
  try {
    await request(app, async send => {
      const postHeaders = { "X-Forwarded-For": "192.0.2.17" };
      const getHeaders = { "X-Forwarded-For": "192.0.2.18" };
      for (const path of ["facebook", "facebook/link", "facebook/web/start", "facebook/web/complete"]) {
        assert.equal((await send(`/api/auth/${path}`, {}, postHeaders)).status, 404);
      }
      for (const path of ["facebook/web/status", "facebook/web/callback"]) {
        assert.equal((await send(`/api/auth/${path}`, undefined, getHeaders, "GET")).status, 404);
      }
    });
  } finally {
    app.set("trust proxy", previousTrust);
  }
});

test("normal application keeps Google disabled by default and omits authentication credentials from logs", async t => {
  const logs = t.mock.method(console, "log", () => {});
  await request(app, async post => {
    try {
      for (const path of ["google", "google/nonce", "GOOGLE/link/"]) {
        const body = path === "GOOGLE/link/" ? { idToken: "synthetic-private-token", password: "synthetic-private-password" } : undefined;
        const response = await post(`/api/auth/${path}`, body);
        assert.equal(response.status, 503);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal((await response.json()).data.code, "DIRECT_SOCIAL_AUTH_DISABLED");
      }
      const malformed = await post("/api/auth/GOOGLE/", '{"idToken": synthetic-sensitive-fragment');
      assert.equal(malformed.status, 400);
      assert.doesNotMatch(await malformed.text(), /synthetic-sensitive-fragment/);
      const large = await post("/api/auth/google", { idToken: "x".repeat(41 * 1024) });
      assert.equal(large.status, 413);
      const compressed = await post("/api/auth/google", "does-not-need-to-be-decoded", { "Content-Encoding": "gzip" });
      assert.equal(compressed.status, 415);
      for (let count = 0; count < 4; count++) {
        assert.equal((await post("/api/auth/google", "malformed-json")).status, 400);
      }
      const limited = await post("/api/auth/google", "malformed-json");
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
  const identity = { provider: "GOOGLE", issuer: "https://accounts.google.com", subject, verified: true, expiresAt: epoch * 1000 + 1000 };
  const link = { userId: user.id, password: "test-password" };
  const login = createDirectSocialLogin({
    verifier: { verifyGoogle: async () => identity },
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
  assert.deepEqual(await login("GOOGLE", { idToken: "synthetic-access-token" }, link), { linked: true });
});

test("isolated Express flow verifies Google, issues customer JWTs and rejects replay", async () => {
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
    const response = await post("/api/auth/google", googleBody);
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
    const replayed = await post("/api/auth/google", googleBody);
    assert.equal(replayed.status, 401);
    assert.equal((await replayed.json()).data.code, "INVALID_OR_REPLAYED_CREDENTIAL");
    const anotherTokenWithUsedNonce = await post("/api/auth/google", await makeGoogleBody({ jti: "second-token" }));
    assert.equal(anotherTokenWithUsedNonce.status, 401);
    assert.deepEqual(events, [
      ["begin", "GOOGLE", googleClaims.sub, "test@gmail.com"], ["commit"],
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

function loginFixture({ identity = {}, repository, clock = now, issueSession } = {}) {
  const replayGuard = createInMemorySocialReplayGuard({ now: clock });
  const { nonce, nonceProof } = replayGuard.issueGoogleNonce();
  const googleIdentity = {
    verified: true, provider: "GOOGLE", issuer: googleClaims.iss, subject: googleClaims.sub,
    email: " Test@gmail.com ", emailEvidence: "google-authoritative", displayName: user.name,
    expiresAt: now() + 100000, nonce, ...identity,
  };
  const login = createDirectSocialLogin({
    verifier: { verifyGoogle: async () => googleIdentity },
    repository, replayGuard, issueSession, createPasswordHash: async () => "synthetic-password-hash",
  });
  return (provider, credentials, link, options) => login(provider, { ...credentials, nonceProof }, link, options);
}

test("Google web provisioning uses no password and records only authoritative email as verified", async () => {
  const { repository, events } = repositoryFixture();
  const login = loginFixture({ repository });
  await login("GOOGLE", { idToken: "synthetic-web-credential" }, undefined, { passwordless: true });
  assert.deepEqual(events[1], ["provision", { name: user.name, email: "test@gmail.com",
    passwordHash: null, emailVerificationStatus: "verified" }]);
  const untrusted = repositoryFixture();
  await assert.rejects(loginFixture({ repository: untrusted.repository, identity: { emailEvidence: "google-verified" } })(
    "GOOGLE", { idToken: "synthetic-low-assurance" }, undefined, { passwordless: true }), { code: "PROVIDER_PROFILE_INCOMPLETE" });
  assert.equal(untrusted.events.length, 1);
});

test("web Google routes use the browser composition and reject cross-origin requests", async () => {
  const web = { isEnabled: () => true, issueGoogleNonce: async () => ({ nonce: "fixture-nonce" }),
    socialLogin: async (provider, credentials, link) => {
      assert.equal(provider, "GOOGLE");
      assert.deepEqual(credentials, { idToken: "fixture-token", nonceProof: "fixture-proof" });
      assert.equal(link, undefined);
      return { token: "fixture-session", user };
    } };
  const router = express().set("trust proxy", "loopback").use((req, _res, next) => {
    req.headers.host = "localhost:5173";
    next();
  }).use(express.json()).use("/api/auth", createAuthRouter({ googleWeb: web }));
  await request(router, async send => {
    const headers = { Origin: "https://localhost:5173", "X-Forwarded-Proto": "https" };
    assert.equal((await send("/api/auth/google/web/nonce", {}, { ...headers, Origin: "https://elsewhere.test" })).status, 403);
    assert.equal((await send("/api/auth/google/web/nonce", {}, { ...headers, "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.equal((await send("/api/auth/google/web/nonce", {}, headers)).status, 200);
    const result = await send("/api/auth/google/web", { idToken: "fixture-token", nonceProof: "fixture-proof" }, headers);
    assert.equal(result.status, 200);
    assert.equal((await result.json()).data.token, "fixture-session");
  });
});

test('web Google linking requires same origin, a customer session and password confirmation', async () => {
  const password = 'synthetic-password';
  const calls = [];
  isolation.setFakePool({ query: async sql => sql.includes('revoked_auth_sessions')
    ? { rowCount: 0 } : { rowCount: 1, rows: [{ id: user.id }] } });
  const web = { isEnabled: () => true, socialLogin: async (...args) => {
    calls.push(args);
    return { linked: true };
  } };
  const router = express().set('trust proxy', 'loopback').use((req, _res, next) => {
    req.headers.host = 'localhost:5173';
    next();
  }).use(express.json()).use('/api/auth', createAuthRouter({ googleWeb: web }));
  const credential = { idToken: 'fixture-token', nonceProof: 'fixture-proof' };
  const headers = { Origin: 'https://localhost:5173', 'X-Forwarded-Proto': 'https' };
  const authorization = `Bearer ${jwt.sign({ userId: user.id, userType: 'CUSTOMER' }, process.env.JWT_SECRET)}`;
  await request(router, async send => {
    const path = '/api/auth/google/web/link';
    assert.equal((await send(path, { ...credential, password }, headers)).status, 401);
    assert.equal((await send(path, { ...credential, password }, { ...headers, authorization, Origin: 'https://elsewhere.test' })).status, 403);
    assert.equal((await send(path, credential, { ...headers, authorization })).status, 400);
    assert.equal(calls.length, 0);
    const response = await send(path, { ...credential, password, userId: 'wrong-user' }, { ...headers, authorization });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { linked: true });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0][2], { userId: user.id, password });
  });
});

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

test("verification workload is bounded and rejects duplicate in-flight credentials before provider calls", async () => {
  let finish;
  const provider = new Promise(resolve => { finish = resolve; });
  let calls = 0;
  const login = createDirectSocialLogin({
    verifier: { verifyGoogle: () => { calls++; return provider; } },
    repository: { withIdentityTransaction: () => assert.fail("Unexpected identity lookup") },
    replayGuard: { canVerify: async () => true },
  });
  const pending = Array.from({ length: 16 }, (_, index) =>
    assert.rejects(login("GOOGLE", { idToken: `synthetic-google-${index}` }), { code: "INVALID_PROVIDER_CREDENTIAL" }));
  try {
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-google-0" }), { code: "INVALID_OR_REPLAYED_CREDENTIAL" });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-google-overflow" }), { code: "PROVIDER_UNAVAILABLE" });
    assert.equal(calls, 16);
  } finally {
    finish(null);
    await Promise.all(pending);
  }
  await assert.rejects(login("GOOGLE", { idToken: "synthetic-google-retry" }), { code: "INVALID_PROVIDER_CREDENTIAL" });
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
  for (const identity of [{ verified: false }, { subject: " " }, { provider: "UNKNOWN" }, { issuer: null }]) {
    const login = loginFixture({ identity, repository });
    await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: "INVALID_PROVIDER_CREDENTIAL" });
  }
  let clock = now();
  const login = loginFixture({ clock: () => clock, identity: { expiresAt: clock + 600000 }, repository });
  clock += 300000;
  await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }), { code: "INVALID_OR_REPLAYED_CREDENTIAL" });
});

function sqlFixture({ mappings = [], users = [user], profiles = [profile], owners = [], fault = {},
  rollbackFails = false, missingInsert = "" } = {}) {
  const statements = [];
  const failure = new Error("Synthetic DB failure");
  const client = {
    async query(sql, params = []) {
      statements.push([sql.split(/\s+/).filter(Boolean).join(" "), params]);
      const failCode = Object.entries(fault).find(([prefix]) => sql.startsWith(prefix))?.[1];
      if (failCode) throw Object.assign(failure, { code: failCode });
      if (missingInsert && sql.startsWith(missingInsert)) return { rows: [] };
      if (sql === "ROLLBACK" && rollbackFails) throw new Error("Synthetic rollback failure");
      if (sql.includes("FROM public.user_auth_providers")) return { rows: mappings };
      if (sql.includes("FROM public.customer_profiles")) return { rows: profiles };
      if (sql.includes("lower(btrim(email))")) return { rows: owners };
      if (sql.includes("FROM public.users")) return { rows: users };
      if (sql.startsWith("INSERT INTO public.users")) return { rows: [{ ...user, email: params[1] }] };
      if (sql.startsWith("INSERT INTO public.customer_profiles")) return { rows: [{ ...profile, user_id: params[0] }] };
      if (sql.startsWith("INSERT INTO public.wallets")) return { rows: [{ customer_id: params[0], balance: "0.00" }] };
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

test("Google mapping with a different canonical email cannot verify the FitPod address", async () => {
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

test("matching authoritative Google login verifies only the mapped customer before commit", async () => {
  const { pool, statements } = sqlFixture({ mappings: [{ id: "mapped", user_id: user.id }],
    users: [{ ...user, email: " TEST@gmail.com " }] });
  const repository = createDirectSocialIdentityRepository({ pool, isDirectMapping: async () => true });
  await loginFixture({ repository })("GOOGLE", { idToken: "synthetic-token" });
  const updates = statements.filter(([sql]) => sql.includes("UPDATE public.users"));
  assert.equal(updates.length, 1);
  assert.equal(updates[0][1][0], user.id);
  assert.match(updates[0][0], /lower\(btrim\(email\)\)/);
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

test("web Google writes verified canonical email, profile, wallet and mapping before issuing a session", async () => {
  const { pool, statements } = sqlFixture();
  const repository = createDirectSocialIdentityRepository({
    pool, canonicalUniquenessVerified: true, recordDirectMapping: async () => true, isDirectMapping: async () => true,
  });
  const login = loginFixture({ repository, issueSession: (created, customerProfile) => {
    assert.equal(statements.at(-2)[0], "COMMIT");
    assert.equal(created.email, "test@gmail.com");
    assert.equal(customerProfile.id, profile.id);
    return "session-issued";
  } });
  assert.equal(await login("GOOGLE", { idToken: "synthetic-web-token" }, undefined, { passwordless: true }), "session-issued");
  const writes = statements.filter(([sql]) => sql.startsWith("INSERT"));
  assert.deepEqual(writes.map(([sql]) => sql.split(" ")[2]), [
    "public.users", "public.customer_profiles", "public.wallets", "public.user_auth_providers",
  ]);
  assert.match(writes[0][0], /email_verification_status\)\s+VALUES \(\$1, \$2, NULL, 'CUSTOMER', 'ACTIVE', 'verified'\)/);
  assert.deepEqual(writes.map(([, params]) => params), [
    [user.name, "test@gmail.com"], [user.id, null], [profile.id], [user.id, "GOOGLE", googleClaims.sub],
  ]);
});

test("password and Google registration roll back when profile or wallet provisioning fails", async () => {
  for (const missingInsert of ["INSERT INTO public.customer_profiles", "INSERT INTO public.wallets"]) {
    const registration = sqlFixture({ missingInsert });
    const query = registration.client.query;
    registration.client.query = async (sql, params) => sql.includes("WHERE LOWER(email)")
      ? { rows: [] } : query(sql, params);
    isolation.setFakePool(registration.pool);
    try {
      const app = express().use(express.json()).use("/api/auth", createAuthRouter());
      await request(app, async post => {
        const response = await post("/api/auth/register", { name: user.name, email: user.email, password: "fixture-only" });
        assert.equal(response.status, 500);
        const body = await response.json();
        assert.equal(body.message, "Registration failed");
        assert.equal(body.data, null);
      });
      const repository = createDirectSocialIdentityRepository({ pool: registration.pool, canonicalUniquenessVerified: true });
      const login = loginFixture({ repository, issueSession: () => assert.fail("Unexpected session") });
      await assert.rejects(login("GOOGLE", { idToken: "synthetic-token" }, undefined, { passwordless: true }));
      assert.equal(registration.statements.filter(([sql]) => sql === "ROLLBACK").length, 2);
      assert.ok(!registration.statements.some(([sql]) => sql === "COMMIT" || sql.startsWith("INSERT INTO public.user_auth_providers")));
    } finally {
      isolation.setFakePool({});
    }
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
      [async () => { throw new TypeError(marker); }, 503, "PROVIDER_UNAVAILABLE"],
      [async () => Response.json({ keys: [], error: { message: marker } }), 401, "INVALID_PROVIDER_CREDENTIAL"],
      [mockTransport(), 500, "SOCIAL_AUTH_FAILED"],
    ]) {
      const repository = { async withIdentityTransaction() { throw new Error(marker); } };
      const router = createAuthRouter(createIsolatedDirectSocial({ env, fetchImpl, repository, now }));
      await request(express().use(express.json()).use("/api/auth", router), async post => {
        const { data: { nonce, nonceProof } } = await (await post("/api/auth/google/nonce")).json();
        const response = await post("/api/auth/google", { idToken: await signGoogle({ nonce }), nonceProof });
        assert.equal(response.status, expected);
        const body = await response.text();
        assert.equal(JSON.parse(body).data.code, code);
        assert.doesNotMatch(body, /synthetic-secret-through-error/);
      });
    }
  } finally {
    Object.assign(console, original);
  }
  assert.deepEqual(logs, []);
});
