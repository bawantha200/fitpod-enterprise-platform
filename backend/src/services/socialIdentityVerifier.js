const crypto = require("crypto");

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);
const MAX_PROVIDER_TOKEN_LENGTH = 32768;

let googleKeysCache = null;
let googleKeysExpiresAt = 0;

const createProviderError = (message, statusCode = 401, code = "INVALID_PROVIDER_CREDENTIAL") => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const requireStringCredential = (value, label) => {
  if (typeof value !== "string" || !value.trim() || value.length > MAX_PROVIDER_TOKEN_LENGTH) {
    throw createProviderError(`A valid ${label} is required.`, 400, "INVALID_REQUEST");
  }
  return value.trim();
};

const getGoogleClientIds = () => {
  const configured = process.env.GOOGLE_CLIENT_IDS || process.env.GOOGLE_CLIENT_ID || "";
  const clientIds = configured.split(",").map(value => value.trim()).filter(Boolean);
  if (!clientIds.length) {
    throw createProviderError("Google authentication is not configured.", 503, "PROVIDER_NOT_CONFIGURED");
  }
  return new Set(clientIds);
};

const loadGoogleKeys = async (forceRefresh = false) => {
  if (!forceRefresh && googleKeysCache && Date.now() < googleKeysExpiresAt) return googleKeysCache;

  let response;
  try {
    response = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw createProviderError("Google identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }
  if (!response.ok) {
    throw createProviderError("Google identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw createProviderError("Google identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }
  if (!Array.isArray(payload.keys)) {
    throw createProviderError("Google identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }

  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 300);
  googleKeysCache = payload.keys;
  googleKeysExpiresAt = Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000;
  return googleKeysCache;
};

const decodeJwtPart = value => {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw createProviderError("Google identity token is invalid.");
  }
};

const verifyGoogleIdToken = async rawIdToken => {
  const idToken = requireStringCredential(rawIdToken, "Google identity token");
  const parts = idToken.split(".");
  if (parts.length !== 3) throw createProviderError("Google identity token is invalid.");

  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw createProviderError("Google identity token is invalid.");
  }

  const googleClients = getGoogleClientIds();
  const keys = await loadGoogleKeys();
  let jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.use || key.use === "sig"));
  if (!jwk) {
    const refreshedKeys = await loadGoogleKeys(true);
    jwk = refreshedKeys.find(key => key.kid === header.kid && key.kty === "RSA" && (!key.use || key.use === "sig"));
  }
  if (!jwk) throw createProviderError("Google identity token is invalid.");

  let signatureIsValid = false;
  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    signatureIsValid = crypto.verify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      publicKey,
      Buffer.from(parts[2], "base64url")
    );
  } catch {
    throw createProviderError("Google identity token is invalid.");
  }
  if (!signatureIsValid) throw createProviderError("Google identity token is invalid.");

  const nowSeconds = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const authorizedPartyIsValid = claims.azp
    ? googleClients.has(claims.azp) && audiences.includes(claims.azp)
    : audiences.length === 1;
  if (
    !GOOGLE_ISSUERS.has(claims.iss) ||
    !audiences.some(audience => googleClients.has(audience)) ||
    !authorizedPartyIsValid ||
    !Number.isFinite(claims.exp) || claims.exp <= nowSeconds ||
    !Number.isFinite(claims.iat) || claims.iat > nowSeconds + 300 ||
    typeof claims.sub !== "string" || !claims.sub ||
    typeof claims.email !== "string" || !claims.email.trim() ||
    !(claims.email_verified === true || claims.email_verified === "true")
  ) {
    throw createProviderError("Google identity token is invalid or does not belong to an eligible account.");
  }

  return {
    providerUserId: claims.sub,
    email: claims.email.trim(),
    name: typeof claims.name === "string" && claims.name.trim()
      ? claims.name.trim()
      : claims.email.split("@")[0],
  };
};

const getFacebookConfig = () => {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;
  if (!appId || !appSecret) {
    throw createProviderError("Facebook authentication is not configured.", 503, "PROVIDER_NOT_CONFIGURED");
  }
  return { appId, appSecret };
};

const facebookGraphUrl = path => {
  const version = process.env.FACEBOOK_GRAPH_API_VERSION || "v27.0";
  if (!/^v\d+\.\d+$/.test(version)) {
    throw createProviderError("Facebook authentication is not configured correctly.", 503, "PROVIDER_NOT_CONFIGURED");
  }
  return `https://graph.facebook.com/${version}/${path}`;
};

const facebookJson = async url => {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw createProviderError("Facebook identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw createProviderError("Facebook identity verification is temporarily unavailable.", 503, "PROVIDER_UNAVAILABLE");
  }
  if (!response.ok || payload.error) {
    throw createProviderError("Facebook access token is invalid.");
  }
  return payload;
};

const verifyFacebookAccessToken = async rawAccessToken => {
  const accessToken = requireStringCredential(rawAccessToken, "Facebook access token");
  const { appId, appSecret } = getFacebookConfig();
  const debugUrl = new URL(facebookGraphUrl("debug_token"));
  debugUrl.searchParams.set("input_token", accessToken);
  debugUrl.searchParams.set("access_token", `${appId}|${appSecret}`);

  const debugResult = await facebookJson(debugUrl.toString());
  const tokenData = debugResult.data;
  if (
    !tokenData || tokenData.is_valid !== true || tokenData.app_id !== appId ||
    tokenData.type !== "USER" || typeof debugResult.user_id !== "string" || !debugResult.user_id
  ) {
    throw createProviderError("Facebook access token is invalid or belongs to another app.");
  }

  const profileUrl = new URL(facebookGraphUrl("me"));
  profileUrl.searchParams.set("fields", "id,name,email");
  profileUrl.searchParams.set("access_token", accessToken);
  const profile = await facebookJson(profileUrl.toString());
  if (
    profile.id !== debugResult.user_id ||
    typeof profile.email !== "string" || !profile.email.trim() ||
    typeof profile.name !== "string" || !profile.name.trim()
  ) {
    throw createProviderError("Facebook did not provide the profile details required to create a FitPod account.", 422, "PROVIDER_PROFILE_INCOMPLETE");
  }

  return {
    providerUserId: profile.id,
    email: profile.email.trim(),
    name: profile.name.trim(),
  };
};

module.exports = { verifyGoogleIdToken, verifyFacebookAccessToken };
