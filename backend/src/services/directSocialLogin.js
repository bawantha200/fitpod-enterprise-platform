const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const bcrypt = require("bcryptjs");
const { issueCustomerSession } = require("./customerSession");
const {
  createDirectSocialIdentityVerifier, SocialAuthError, readCredential,
} = require("./directSocialIdentityVerifier");

const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const digest = value => createHash("sha256").update(value).digest("hex");
const replayError = () => new SocialAuthError(401, "INVALID_OR_REPLAYED_CREDENTIAL", "Start a new provider sign-in.");
const busyError = () => new SocialAuthError(503, "PROVIDER_UNAVAILABLE", "Login verification is temporarily unavailable.");

// For isolated use. A future multi-instance deployment needs a shared, atomic store.
function createInMemorySocialReplayGuard({ now = Date.now, capacity = 1024 } = {}) {
  const nonces = new Map();
  const credentials = new Map();
  const purge = () => {
    const time = now();
    for (const [key, challenge] of nonces) {
      if (challenge.expiry <= time) nonces.delete(key);
    }
    for (const [key, expiry] of credentials) {
      if (expiry <= time) credentials.delete(key);
    }
    return time;
  };
  const checkCapacity = store => {
    if (store.size >= capacity) throw busyError();
  };
  const findChallenge = nonceProof => typeof nonceProof === "string" && proofPattern.test(nonceProof)
    ? nonces.get(digest(nonceProof)) : undefined;
  return {
    issueGoogleNonce() {
      const time = purge();
      checkCapacity(nonces);
      const nonce = randomBytes(32).toString("base64url");
      const nonceProof = randomBytes(32).toString("base64url");
      nonces.set(digest(nonceProof), { nonceHash: digest(nonce), expiry: time + 300000 });
      return { nonce, nonceProof };
    },
    canVerify({ provider, nonceProof, credentialHash }) {
      purge();
      return !credentials.has(`${provider}:${credentialHash}`) &&
        (provider !== "GOOGLE" || Boolean(findChallenge(nonceProof)));
    },
    consume({ nonce, nonceProof, provider, credentialHash, expiresAt }) {
      const time = purge();
      const key = `${provider}:${credentialHash}`;
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= time || credentials.has(key)) return false;
      checkCapacity(credentials);
      if (provider === "GOOGLE") {
        const challenge = findChallenge(nonceProof);
        if (!challenge || typeof nonce !== "string" || !proofPattern.test(nonce) ||
            !timingSafeEqual(Buffer.from(challenge.nonceHash, "hex"), Buffer.from(digest(nonce), "hex"))) return false;
        nonces.delete(digest(nonceProof));
      }
      credentials.set(key, expiresAt);
      return true;
    },
  };
}

function createDirectSocialLogin({
  verifier, repository, replayGuard, issueSession = issueCustomerSession,
  createPasswordHash = () => bcrypt.hash(randomBytes(48).toString("base64url"), 10),
}) {
  const inFlight = new Set();
  const maxProviderVerifications = 16;
  return async (provider, credentials, link) => {
    if (provider !== "GOOGLE" && provider !== "FACEBOOK") {
      throw new SocialAuthError(400, "UNSUPPORTED_PROVIDER", "Unsupported authentication provider.");
    }
    const credential = readCredential(credentials, provider === "GOOGLE" ? "idToken" : "accessToken");
    const nonceProof = provider === "GOOGLE" ? credentials.nonceProof : undefined;
    const credentialHash = digest(credential);
    const attempt = { provider, nonceProof, credentialHash };
    const key = `${provider}:${credentialHash}`;
    if (inFlight.has(key)) throw replayError();
    if (inFlight.size >= maxProviderVerifications) throw busyError();
    inFlight.add(key);
    let identity;
    try {
      if (!await replayGuard.canVerify(attempt)) throw replayError();
      identity = provider === "GOOGLE"
        ? await verifier.verifyGoogle(credential)
        : await verifier.verifyFacebook(credential);
    } finally {
      inFlight.delete(key);
    }
    if (identity?.verified !== true || identity.provider !== provider ||
        typeof identity.subject !== "string" || !/^[\x21-\x7e]{1,255}$/.test(identity.subject) ||
        typeof identity.issuer !== "string" || !identity.issuer) {
      throw new SocialAuthError(401, "INVALID_PROVIDER_CREDENTIAL", "Provider verification failed.");
    }
    const consumed = await replayGuard.consume({
      ...attempt, nonce: identity.nonce, expiresAt: identity.expiresAt,
    });
    if (consumed !== true) {
      throw replayError();
    }

    const email = identity.email?.trim().toLowerCase() || null;
    const customer = await repository.withIdentityTransaction(identity, email, async transaction => {
      const mapped = await transaction.findDirectCustomer();
      if (link) return requireEligibleCustomer(await transaction.linkDirectCustomer(link, mapped));
      if (mapped) return requireEligibleCustomer(mapped);

      if (email) {
        const matches = await transaction.findCanonicalEmailOwners();
        if (matches.length > 1) {
          throw new SocialAuthError(409, "ACCOUNT_EMAIL_CONFLICT", "The account could not be resolved. Contact support.");
        }
        if (matches.length === 1) {
          throw new SocialAuthError(409, "ACCOUNT_LINKING_REQUIRED",
            "Sign in with the existing FitPod method or contact support.");
        }
      }
      if (provider !== "GOOGLE" || !email || !identity.displayName ||
          identity.emailEvidence !== "google-authoritative") {
        throw new SocialAuthError(422, "PROVIDER_PROFILE_INCOMPLETE",
          "A provider-verified email and profile name are required to create a FitPod account.");
      }
      await transaction.assertProvisioningReady();
      const provisioned = await transaction.provisionDirectCustomer({
        name: identity.displayName, email, passwordHash: await createPasswordHash(),
      });
      return requireEligibleCustomer(provisioned);
    });

    // The repository resolves only after a confirmed commit. Never issue a token on a conflict.
    if (link) return { linked: true };
    return issueSession(customer.user, customer.profile);
  };
}

function requireEligibleCustomer(customer) {
  if (customer?.user?.deleted_at !== null || customer.user.account_status !== "ACTIVE") {
    throw new SocialAuthError(403, "ACCOUNT_INACTIVE", "This FitPod account is inactive.");
  }
  if (customer.user.user_type !== "CUSTOMER" || !customer.user.id || !customer.profile?.id) {
    throw new SocialAuthError(403, "CUSTOMER_ACCOUNT_REQUIRED", "An eligible customer account is required.");
  }
  return customer;
}

// Explicit isolated composition. The application entry point has no composition for this flow.
function createIsolatedDirectSocial({ env, fetchImpl, repository, now = Date.now }) {
  if (!env || typeof fetchImpl !== "function" || typeof repository?.withIdentityTransaction !== "function") {
    throw new TypeError("Isolated social authentication requires explicit config, transport, and persistence.");
  }
  const replayGuard = createInMemorySocialReplayGuard({ now });
  const verifier = createDirectSocialIdentityVerifier({ env, fetchImpl, now });
  return {
    isEnabled: () => env.DIRECT_SOCIAL_AUTH_ENABLED === "true",
    issueGoogleNonce: replayGuard.issueGoogleNonce,
    socialLogin: createDirectSocialLogin({ verifier, repository, replayGuard }),
  };
}

module.exports = { createDirectSocialLogin, createInMemorySocialReplayGuard, createIsolatedDirectSocial };
