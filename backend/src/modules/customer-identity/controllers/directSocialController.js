const { apiResponse } = require("../../../shared/http/apiResponse");
const { SocialAuthError } = require("../services/directSocialIdentityVerifier");

const disabled = res => res.status(503).json(apiResponse(false, "Direct social authentication is disabled.", {
  code: "DIRECT_SOCIAL_AUTH_DISABLED",
}));

const logGoogleDiagnostic = (event, details = {}) => {
  if (process.env.NODE_ENV !== "production" && (process.env.NODE_ENV === "development" || process.argv.includes("--local-development"))) {
    console.info("[GoogleAuth]", { event, ...details });
  }
};

function createSocialEndpoint(operation, { isEnabled = () => false } = {}, diagnosticFlow) {
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (diagnosticFlow) logGoogleDiagnostic(diagnosticFlow, { step: "request_received" });
    try {
      if (!operation || !isEnabled()) {
        if (diagnosticFlow) logGoogleDiagnostic(diagnosticFlow, { step: "rejected", status: 503, errorCode: "DIRECT_SOCIAL_AUTH_DISABLED" });
        return disabled(res);
      }
      const result = await operation(req, res);
      if (diagnosticFlow) logGoogleDiagnostic(diagnosticFlow, { step: "response_sent", status: res.statusCode });
      return result;
    } catch (error) {
      if (error instanceof SocialAuthError) {
        if (diagnosticFlow) logGoogleDiagnostic(diagnosticFlow, { step: "rejected", status: error.statusCode, errorCode: error.code });
        return res.status(error.statusCode).json(apiResponse(false, error.message, { code: error.code }));
      }
      res.authFailureCode = error?.code;
      if (diagnosticFlow) logGoogleDiagnostic(diagnosticFlow, { step: "rejected", status: 500, errorCode: "SOCIAL_AUTH_FAILED" });
      return res.status(500).json(apiResponse(false, "Social authentication failed.", {
        code: "SOCIAL_AUTH_FAILED",
      }));
    }
  };
}

function createDirectSocialHandler(provider, options = {}, linking = false) {
  const operation = options.socialLogin && (async (req, res) => {
    if (!req.is("application/json")) {
      throw new SocialAuthError(415, "INVALID_REQUEST", "A JSON credential is required.");
    }
    let link;
    if (linking) {
      const password = req.body?.password;
      if (!req.user?.id || typeof password !== "string" || !password || Buffer.byteLength(password) > 72) {
        throw new SocialAuthError(400, "ACCOUNT_REAUTHENTICATION_REQUIRED", "Verify your existing FitPod password to link an account.");
      }
      link = { userId: req.user.id, password };
    }
    const result = await options.socialLogin(provider, req.body, link);
    return res.status(200).json(apiResponse(true, `${provider} authentication successful`, result));
  });
  const flow = provider === "GOOGLE" ? (linking ? "google_link" : "google_auth") : null;
  return createSocialEndpoint(operation, options, flow);
}

function createGoogleNonceHandler(options = {}) {
  const operation = options.issueGoogleNonce && (async (_req, res) => {
    const challenge = await options.issueGoogleNonce();
    return res.status(200).json(apiResponse(true, "Google sign-in nonce issued", challenge));
  });
  return createSocialEndpoint(operation, options, "google_nonce");
}

function handleDirectSocialBodyError(error, req, res, next) {
  if (req.method !== "POST") return next(error);
  const status = [400, 413, 415].includes(error.status) ? error.status : 400;
  res.set("Cache-Control", "no-store");
  return res.status(status).json(apiResponse(false, "The social authentication request could not be read.", {
    code: "INVALID_REQUEST",
  }));
}

module.exports = { createDirectSocialHandler, createGoogleNonceHandler, handleDirectSocialBodyError };
