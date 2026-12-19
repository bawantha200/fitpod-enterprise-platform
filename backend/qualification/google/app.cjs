const { createHash, randomBytes } = require("node:crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const { createDirectSocialIdentityVerifier, SocialAuthError } = require("../../src/modules/customer-identity/services/directSocialIdentityVerifier");
const { createDirectSocialLogin, createInMemorySocialReplayGuard } = require("../../src/modules/customer-identity/services/directSocialLogin");
const { issueCustomerSession } = require("../../src/modules/customer-identity/services/customerSession");
const { createDirectSocialHandler, createGoogleNonceHandler, handleDirectSocialBodyError } =
  require("../../src/modules/customer-identity/controllers/directSocialController");

const HOST = "127.0.0.1";
const PORT = 8765;
const KEY_URL = "https://www.googleapis.com/oauth2/v3/certs";
const CLIENT_ID = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;
const SESSION_NAMESPACE = "fitpod-track-b42";
const user = Object.freeze({ id: `qualification-${randomBytes(12).toString("hex")}`,
  name: "Qualification Customer", email: "google-qualification@example.invalid",
  user_type: "CUSTOMER", deleted_at: null, account_status: "ACTIVE" });
const profile = Object.freeze({ id: "google-qualification-profile" });

function readConfig(env) {
  const webClientId = env.FITPOD_B42_WEB_CLIENT_ID?.trim();
  const androidClientId = env.FITPOD_B42_ANDROID_CLIENT_ID?.trim();
  const testEmail = env.FITPOD_B42_TEST_EMAIL?.trim().toLowerCase();
  if (env.FITPOD_B42_CONFIRMED_NONPRODUCTION !== "1" || !CLIENT_ID.test(webClientId || "") ||
      !CLIENT_ID.test(androidClientId || "") || webClientId === androidClientId ||
      !testEmail || testEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
    throw new Error("Set the Track B.4.2 nonproduction confirmation, both public OAuth client IDs and a local test account address.");
  }
  return { webClientId, androidClientId, testEmail };
}

function createGoogleQualificationApp({ config, fetchJwks, record = () => {}, hostHeader = `${HOST}:${PORT}` }) {
  const signingKey = randomBytes(64);
  const signing = { signingKey, expiresIn: "10m", issuer: SESSION_NAMESPACE, audience: SESSION_NAMESPACE };
  let boundIdentity;
  const rejectAccount = () => new SocialAuthError(403, "QUALIFICATION_ACCOUNT_REQUIRED",
    "Use the approved qualification account with Google-authoritative email evidence.");
  const repository = {
    async withIdentityTransaction(identity, email, work) {
      if (identity.provider !== "GOOGLE" || identity.emailEvidence !== "google-authoritative" || email !== config.testEmail) {
        throw rejectAccount();
      }
      const key = createHash("sha256").update(`${identity.issuer}\0${identity.subject}`).digest("hex");
      if (boundIdentity && boundIdentity !== key) throw rejectAccount();
      const result = await work({ findDirectCustomer: async () => ({ user, profile }) });
      if (boundIdentity && boundIdentity !== key) throw rejectAccount();
      record("fixture", { resolution: boundIdentity ? "existing-mapping" : "single-fixture-bound" });
      boundIdentity = key;
      return result;
    },
  };
  const verifier = createDirectSocialIdentityVerifier({
    env: { GOOGLE_CLIENT_ID: config.webClientId }, googleQualificationPresenter: config.androidClientId,
    fetchImpl: (url, options) => {
      if (String(url) !== KEY_URL) throw new Error("Provider request outside Google key endpoint.");
      return fetchJwks(url, options);
    },
    onVerifiedGoogleClaims: claims => record("verified-claims", claims),
  });
  const memory = createInMemorySocialReplayGuard();
  const replayGuard = {
    canVerify(attempt) {
      const allowed = memory.canVerify(attempt);
      if (!allowed) record("challenge", { result: "unknown-proof-or-replay-rejected" });
      return allowed;
    },
    consume(attempt) {
      const consumed = memory.consume(attempt);
      record("challenge", { result: consumed ? "signed-nonce-bound-and-consumed" : "signed-nonce-binding-rejected" });
      return consumed;
    },
  };
  const routes = {
    isEnabled: () => true, issueGoogleNonce: memory.issueGoogleNonce,
    socialLogin: createDirectSocialLogin({
      verifier, repository, replayGuard,
      issueSession: (customer, customerProfile) => issueCustomerSession(customer, customerProfile, signing),
    }),
  };

  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST" || req.headers.host !== hostHeader || req.headers.origin ||
        req.headers["x-fitpod-qualification"] !== SESSION_NAMESPACE || !req.is("application/json")) {
      return res.status(403).json({ success: false, data: { code: "QUALIFICATION_REQUEST_DENIED" } });
    }
    next();
  });
  app.use(rateLimit({ windowMs: 60_000, limit: 30, legacyHeaders: false }));
  app.use(express.json({ limit: "40kb", inflate: false }));
  app.post("/qualification/config", (_req, res) => res.json({ success: true, data: { webClientId: config.webClientId } }));
  app.post("/api/auth/google/nonce", createGoogleNonceHandler(routes));
  app.post("/api/auth/google", createDirectSocialHandler("GOOGLE", routes));
  app.post("/qualification/session", (req, res) => {
    try {
      const token = req.body?.token;
      if (typeof token !== "string" || token.length > 4096) throw new Error();
      const session = jwt.verify(token, signingKey, { algorithms: ["HS256"], issuer: SESSION_NAMESPACE, audience: SESSION_NAMESPACE });
      if (session.userId !== user.id || session.userType !== "CUSTOMER" || session.role !== null) throw new Error();
      record("session", { result: "dedicated-fitpod-jwt-verified" });
      return res.json({ success: true, data: { qualificationSession: true } });
    } catch {
      return res.status(401).json({ success: false, data: { code: "QUALIFICATION_SESSION_INVALID" } });
    }
  });
  app.use(handleDirectSocialBodyError);
  app.use((_req, res) => res.status(404).json({ success: false, data: { code: "QUALIFICATION_ROUTE_UNAVAILABLE" } }));
  return app;
}

module.exports = { HOST, PORT, KEY_URL, createGoogleQualificationApp, readConfig };
