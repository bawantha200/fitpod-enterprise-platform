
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

module.exports = {
  verifyGoogleIdToken,
};
