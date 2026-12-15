
const MAX_PROVIDER_TOKEN_LENGTH = 32768;

let joseModulePromise = null;
let neonJwks = null;

const createProviderError = (
  message,
  statusCode = 401,
  code = "INVALID_PROVIDER_CREDENTIAL"
) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const requireStringCredential = (value, label) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > MAX_PROVIDER_TOKEN_LENGTH
  ) {
    throw createProviderError(
      `A valid ${label} is required.`,
      400,
      "INVALID_REQUEST"
    );
  }

  return value.trim();
};

// Load jose dynamically because this backend uses CommonJS.
const getJose = async () => {
  if (!joseModulePromise) {
    joseModulePromise = import("jose");
  }

  try {
    return await joseModulePromise;
  } catch {
    throw createProviderError(
      "Neon Auth token verification is unavailable.",
      503,
      "PROVIDER_UNAVAILABLE"
    );
  }
};

const getNeonAuthConfig = () => {
  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const jwksUrl = process.env.NEON_AUTH_JWKS_URL;

  if (!baseUrl || !jwksUrl) {
    throw createProviderError(
      "Neon Auth is not configured.",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }

  try {
    const base = new URL(baseUrl);
    const jwks = new URL(jwksUrl);

    if (
      base.protocol !== "https:" ||
      jwks.protocol !== "https:"
    ) {
      throw new Error("HTTPS is required.");
    }

    return {
      issuer: base.origin,
      jwksUrl: jwks.toString(),
    };
  } catch {
    throw createProviderError(
      "Neon Auth configuration is invalid.",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }
};

const getNeonJwks = async () => {
  const { createRemoteJWKSet } = await getJose();
  const { jwksUrl } = getNeonAuthConfig();

  if (!neonJwks) {
    neonJwks = createRemoteJWKSet(new URL(jwksUrl), {
      timeoutDuration: 5000,
      cooldownDuration: 30000,
      cacheMaxAge: 600000,
    });
  }

  return neonJwks;
};

// Receives the Neon Auth session.access_token after Google sign-in.
// This is NOT a raw Google ID token.
const verifyGoogleIdToken = async rawAccessToken => {
  const accessToken = requireStringCredential(
    rawAccessToken,
    "Neon Auth access token"
  );

  const { jwtVerify } = await getJose();
  const { issuer } = getNeonAuthConfig();
  const jwks = await getNeonJwks();

  let payload;

  try {
    const verified = await jwtVerify(accessToken, jwks, {
      issuer,
      audience: issuer,
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "email", "emailVerified", "exp", "iat"],
      clockTolerance: 5,
    });

    payload = verified.payload;
  } catch (error) {
    if (
      error.code === "ERR_JWKS_TIMEOUT" ||
      error instanceof TypeError
    ) {
      throw createProviderError(
        "Neon Auth identity verification is temporarily unavailable.",
        503,
        "PROVIDER_UNAVAILABLE"
      );
    }

    throw createProviderError(
      "Neon Auth access token is invalid or expired."
    );
  }

  if (
    typeof payload.sub !== "string" ||
    !payload.sub.trim() ||
    typeof payload.email !== "string" ||
    !payload.email.trim() ||
    payload.emailVerified !== true
  ) {
    throw createProviderError(
      "Neon Auth did not provide a verified email and the required account details.",
      422,
      "PROVIDER_PROFILE_INCOMPLETE"
    );
  }

  const email = payload.email.trim();

  return {
    providerUserId: payload.sub,
    email,
    name:
      typeof payload.name === "string" && payload.name.trim()
        ? payload.name.trim()
        : email.split("@")[0],
  };
};

// FACEBOOK VERIFICATION
// Existing Facebook verification logic is preserved.

const getFacebookConfig = () => {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;

  if (!appId || !appSecret) {
    throw createProviderError(
      "Facebook authentication is not configured.",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }

  return { appId, appSecret };
};

const facebookGraphUrl = path => {
  const version = process.env.FACEBOOK_GRAPH_API_VERSION || "v27.0";

  if (!/^v\d+\.\d+$/.test(version)) {
    throw createProviderError(
      "Facebook authentication is not configured correctly.",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }

  return `https://graph.facebook.com/${version}/${path}`;
};

const facebookJson = async url => {
  let response;

  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw createProviderError(
      "Facebook identity verification is temporarily unavailable.",
      503,
      "PROVIDER_UNAVAILABLE"
    );
  }

  let payload;

  try {
    payload = await response.json();
  } catch {
    throw createProviderError(
      "Facebook identity verification is temporarily unavailable.",
      503,
      "PROVIDER_UNAVAILABLE"
    );
  }

  if (!response.ok || payload.error) {
    throw createProviderError("Facebook access token is invalid.");
  }

  return payload;
};

const verifyFacebookAccessToken = async rawAccessToken => {
  const accessToken = requireStringCredential(
    rawAccessToken,
    "Facebook access token"
  );

  const { appId, appSecret } = getFacebookConfig();

  const debugUrl = new URL(facebookGraphUrl("debug_token"));

  debugUrl.searchParams.set("input_token", accessToken);
  debugUrl.searchParams.set(
    "access_token",
    `${appId}|${appSecret}`
  );

  const debugResult = await facebookJson(debugUrl.toString());
  const tokenData = debugResult.data;

  if (
    !tokenData ||
    tokenData.is_valid !== true ||
    tokenData.app_id !== appId ||
    tokenData.type !== "USER" ||
    typeof tokenData.user_id !== "string" ||
    !tokenData.user_id
  ) {
    throw createProviderError(
      "Facebook access token is invalid or belongs to another app."
    );
  }

  const profileUrl = new URL(facebookGraphUrl("me"));

  profileUrl.searchParams.set("fields", "id,name,email");
  profileUrl.searchParams.set("access_token", accessToken);

  const profile = await facebookJson(profileUrl.toString());

  if (
    profile.id !== tokenData.user_id ||
    typeof profile.email !== "string" ||
    !profile.email.trim() ||
    typeof profile.name !== "string" ||
    !profile.name.trim()
  ) {
    throw createProviderError(
      "Facebook did not provide the profile details required to create a FitPod account.",
      422,
      "PROVIDER_PROFILE_INCOMPLETE"
    );
  }

  return {
    providerUserId: profile.id,
    email: profile.email.trim(),
    name: profile.name.trim(),
  };
};

module.exports = {
  verifyGoogleIdToken,
  verifyFacebookAccessToken,
};
