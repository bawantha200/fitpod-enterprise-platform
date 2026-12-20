const { allowPort, revokePort } = require("./trackBIsolation.cjs");
const { once } = require("node:events");
const http = require("node:http");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const jwt = require("jsonwebtoken");
const { createGoogleQualificationApp, KEY_URL, readConfig } = require("../qualification/google/app.cjs");
const { createDirectSocialIdentityVerifier } = require("../src/modules/customer-identity/services/directSocialIdentityVerifier");

const config = { webClientId: "123-web.apps.googleusercontent.com", androidClientId: "123-android.apps.googleusercontent.com",
  testEmail: "qualification.fixture@gmail.com" };

test("Google qualification requires distinct public client IDs and explicit nonproduction config", () => {
  assert.throws(() => readConfig({}), /nonproduction confirmation/);
  const env = { FITPOD_B42_CONFIRMED_NONPRODUCTION: "1", FITPOD_B42_WEB_CLIENT_ID: config.webClientId,
    FITPOD_B42_ANDROID_CLIENT_ID: config.androidClientId, FITPOD_B42_TEST_EMAIL: config.testEmail };
  assert.deepEqual(readConfig(env), config);
  assert.throws(() => readConfig({ ...env, FITPOD_B42_ANDROID_CLIENT_ID: config.webClientId }), /both public OAuth client IDs/);
});

test("isolated Google HTTP qualification verifies signed claims, challenge binding, fixture ownership and its own JWT", async () => {
  const jose = await import("jose");
  const { privateKey, publicKey } = await jose.generateKeyPair("RS256", { extractable: true });
  const publicJwk = { ...await jose.exportJWK(publicKey), kid: "b42-test" };
  const fetchJwks = async url => {
    assert.equal(String(url), KEY_URL);
    return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
  };
  const evidence = [];
  const server = http.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.on("request", createGoogleQualificationApp({ config, fetchJwks, hostHeader: `127.0.0.1:${port}`,
    record(event, entry) { evidence.push({ event, ...entry }); } }));
  allowPort(port);
  const post = (path, body = {}, headers = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-FitPod-Qualification": "fitpod-track-b42", ...headers },
  });
  const newChallenge = async () => (await (await post("/api/auth/google/nonce")).json()).data;
  const sign = (nonce, claims = {}, subject = "synthetic-google-fixture-id") => new jose.SignJWT({
    nonce, azp: config.androidClientId, email: config.testEmail, email_verified: true, ...claims,
  }).setProtectedHeader({ alg: "RS256", kid: publicJwk.kid })
    .setIssuer("https://accounts.google.com").setAudience(config.webClientId).setSubject(subject)
    .setIssuedAt().setExpirationTime("5m").sign(privateKey);
  try {
    assert.equal((await post("/qualification/config", {}, { Origin: "https://example.invalid" })).status, 403);
    assert.equal((await post("/qualification/config", {}, { "X-FitPod-Qualification": "" })).status, 403);
    assert.equal((await post("/api/auth/facebook", { accessToken: "synthetic-facebook-token" })).status, 404);
    const challenge = await newChallenge();
    const other = await newChallenge();
    const idToken = await sign(challenge.nonce);
    const strict = createDirectSocialIdentityVerifier({ env: { GOOGLE_CLIENT_ID: config.webClientId }, fetchImpl: fetchJwks });
    await assert.rejects(strict.verifyGoogle(idToken), { code: "INVALID_PROVIDER_CREDENTIAL" });
    for (const nonceProof of ["A".repeat(43), other.nonceProof]) {
      const res = await post("/api/auth/google", { idToken, nonceProof });
      assert.equal(res.status, 401);
      assert.equal((await res.json()).data.code, "INVALID_OR_REPLAYED_CREDENTIAL");
    }
    const wrongPresenter = await sign(challenge.nonce, { azp: "123-another.apps.googleusercontent.com" });
    assert.equal((await post("/api/auth/google", { idToken: wrongPresenter, nonceProof: challenge.nonceProof })).status, 401);
    const wrongAccount = await sign(challenge.nonce, { email: "different.fixture@gmail.com" });
    assert.equal((await post("/api/auth/google", { idToken: wrongAccount, nonceProof: challenge.nonceProof })).status, 403);
    // A verified but unauthorized account consumed its own proof. Use a fresh challenge for success.
    const usable = await newChallenge();
    const request = { idToken: await sign(usable.nonce), nonceProof: usable.nonceProof };
    const success = await post("/api/auth/google", request);
    assert.equal(success.status, 200);
    const { token, user } = (await success.json()).data;
    assert.equal(user.email, "google-qualification@example.invalid");
    assert.equal(jwt.decode(token).iss, "fitpod-track-b42");
    assert.throws(() => jwt.verify(token, process.env.JWT_SECRET), /invalid signature/);
    assert.equal((await post("/qualification/session", { token })).status, 200);
    assert.equal((await post("/qualification/session", { token: jwt.sign({ userId: user.id }, process.env.JWT_SECRET) })).status, 401);
    assert.equal((await post("/api/auth/google", request)).status, 401);
    const returning = await newChallenge();
    const mapped = await post("/api/auth/google", { idToken: await sign(returning.nonce), nonceProof: returning.nonceProof });
    assert.equal((await mapped.json()).data.user.id, user.id);
    const reassignment = await newChallenge();
    assert.equal((await post("/api/auth/google", {
      idToken: await sign(reassignment.nonce, {}, "different-synthetic-subject"), nonceProof: reassignment.nonceProof,
    })).status, 403);
    assert.ok(evidence.some(entry => entry.presenter === "registered-android" && entry.signedNonce === "present"));
    assert.ok(evidence.some(entry => entry.result === "signed-nonce-binding-rejected"));
    assert.ok(evidence.some(entry => entry.result === "signed-nonce-bound-and-consumed"));
    assert.ok(evidence.some(entry => entry.result === "dedicated-fitpod-jwt-verified"));
    assert.ok(evidence.some(entry => entry.resolution === "existing-mapping"));
    assert.doesNotMatch(JSON.stringify(evidence), /gmail\.com|googleusercontent|synthetic-google-fixture-id/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    revokePort(port);
  }
});
