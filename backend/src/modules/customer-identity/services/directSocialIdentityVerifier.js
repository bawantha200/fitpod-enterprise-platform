const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_KEYS = "https://www.googleapis.com/oauth2/v3/certs";
const MAX_TOKEN_LENGTH = 32768;
const EMAIL_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

/**
 * @typedef {Object} VerifiedProviderIdentity
 * @property {"GOOGLE"} provider
 * @property {string} subject Stable identifier within the verified issuer.
 * @property {string} issuer Canonical Google issuer.
 * @property {string | null} email
 * @property {"missing" | "google-verified" | "google-authoritative"} emailEvidence
 * @property {string | null} displayName
 * @property {string | null} profileImage
 * @property {true} verified
 * @property {number} expiresAt Expiry in milliseconds since the Unix epoch.
 * @property {string} [nonce] Google token nonce.
 */

class SocialAuthError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const invalid = () => new SocialAuthError(401, "INVALID_PROVIDER_CREDENTIAL",
  "The provider credential is invalid or expired.");
const unavailable = () => new SocialAuthError(503, "PROVIDER_UNAVAILABLE",
  "Provider verification is temporarily unavailable.");
const notConfigured = () => new SocialAuthError(503, "PROVIDER_NOT_CONFIGURED",
  "The authentication provider is not configured.");
const logGoogleVerification = reason => {
  if (process.env.NODE_ENV !== "production" && (process.env.NODE_ENV === "development" || process.argv.includes("--local-development"))) {
    console.warn("[GoogleAuth] verification rejected", { reason });
  }
};

function readCredential(credentials, field) {
  const value = credentials?.[field];
  if (typeof value !== "string" || !value.length || value.length > MAX_TOKEN_LENGTH ||
      /[^\x21-\x7e]/.test(value)) {
    throw new SocialAuthError(400, "INVALID_REQUEST", `A valid ${field} is required.`);
  }
  return value;
}

function cleanText(value, limit) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= limit && !/[\u0000-\u001f\u007f]/.test(text) ? text : null;
}

function readEmail(value) {
  const email = cleanText(value, 255);
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function readImage(value) {
  const image = cleanText(value, 2048);
  if (!image) return null;
  try {
    const url = new URL(image);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function createDirectSocialIdentityVerifier({
  env = process.env, fetchImpl = globalThis.fetch, googleKeySet, now = Date.now,
  googleQualificationPresenter, onVerifiedGoogleClaims,
} = {}) {
  let googleKeys = googleKeySet;
  let jose;

  /** @returns {Promise<VerifiedProviderIdentity>} */
  async function verifyGoogle(credential) {
    const audiences = (env.GOOGLE_CLIENT_IDS || env.GOOGLE_CLIENT_ID || "")
      .split(",").map(value => value.trim()).filter(Boolean);
    if (!audiences.length) throw notConfigured();
    let payload;
    try {
      jose ||= import("jose");
      const { createRemoteJWKSet, jwtVerify, customFetch } = await jose;
      googleKeys ||= createRemoteJWKSet(new URL(GOOGLE_KEYS), {
        timeoutDuration: 5000,
        [customFetch]: (...args) => fetchImpl(...args),
      });
      ({ payload } = await jwtVerify(credential, googleKeys, {
        issuer: GOOGLE_ISSUERS,
        audience: audiences,
        algorithms: ["RS256"],
        requiredClaims: ["sub", "iat", "exp", "nonce"],
        currentDate: new Date(now()),
        maxTokenAge: "10m",
      }));
    } catch (error) {
      if (error instanceof TypeError ||
          ["ERR_JWKS_TIMEOUT", "ERR_JWKS_INVALID", "ERR_JOSE_GENERIC", "ERR_MODULE_NOT_FOUND"].includes(error?.code)) {
        logGoogleVerification("jwks_or_verifier_unavailable");
        throw unavailable();
      }
      if (error?.claim === "aud") logGoogleVerification("audience_mismatch");
      else if (error?.code === "ERR_JWT_EXPIRED" || error?.claim === "iat") logGoogleVerification("token_expired_or_too_old");
      else logGoogleVerification("token_signature_or_claims_invalid");
      throw invalid();
    }

    const tokenAudiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    const hasAuthorizedParty = payload.azp !== undefined;
    const androidPresenter = googleQualificationPresenter || env.GOOGLE_ANDROID_CLIENT_ID;
    const qualifiedPresenter = typeof androidPresenter === "string" &&
      audiences.length === 1 && tokenAudiences.length === 1 &&
      payload.azp === androidPresenter;
    if (!tokenAudiences.length || !tokenAudiences.every(audience => audiences.includes(audience))) {
      logGoogleVerification("audience_mismatch");
      throw invalid();
    }
    if ((tokenAudiences.length > 1 && !hasAuthorizedParty) ||
        (hasAuthorizedParty && !qualifiedPresenter && !tokenAudiences.includes(payload.azp))) {
      logGoogleVerification("authorized_presenter_mismatch");
      throw invalid();
    }
    if (typeof payload.nonce !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(payload.nonce)) {
      logGoogleVerification("nonce_invalid");
      throw invalid();
    }
    if (typeof payload.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(payload.sub) ||
        !Number.isSafeInteger(payload.exp) || !Number.isSafeInteger(payload.iat) ||
        payload.iat >= payload.exp) {
      logGoogleVerification("required_claims_invalid");
      throw invalid();
    }
    const email = readEmail(payload.email);
    const emailVerified = Boolean(email && payload.email_verified === true);
    const emailDomain = email?.split("@")[1]?.toLowerCase();
    const hostedDomain = typeof payload.hd === "string" && EMAIL_DOMAIN.test(payload.hd)
      ? payload.hd.toLowerCase() : null;
    const authoritativeEmail = emailVerified && (emailDomain === "gmail.com" || emailDomain === hostedDomain);
    const emailEvidence = !email ? "missing" : authoritativeEmail ? "google-authoritative"
      : emailVerified ? "google-verified" : "unverified";
    onVerifiedGoogleClaims?.({
      signature: "verified", issuer: payload.iss === GOOGLE_ISSUERS[0] ? "canonical" : "legacy",
      audience: "matched", presenter: qualifiedPresenter ? "registered-android" : hasAuthorizedParty ? "audience" : "absent",
      subject: "valid", times: "valid", signedNonce: "present", emailEvidence,
    });
    return {
      provider: "GOOGLE", subject: payload.sub, issuer: "https://accounts.google.com",
      email, emailEvidence,
      displayName: cleanText(payload.name, 255), profileImage: readImage(payload.picture),
      verified: true, expiresAt: payload.exp * 1000, nonce: payload.nonce,
    };
  }

  return { verifyGoogle };
}

module.exports = { createDirectSocialIdentityVerifier, readCredential, SocialAuthError };
