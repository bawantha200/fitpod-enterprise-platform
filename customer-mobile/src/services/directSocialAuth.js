const NONCE_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const COMPACT_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const messages = {
  ACCOUNT_LINKING_REQUIRED: ['Existing FitPod Account', 'Sign in using your existing FitPod method or contact support.'],
  ACCOUNT_EMAIL_CONFLICT: ['Account Could Not Be Resolved', 'Contact FitPod support to resolve your account.'],
  PROVIDER_IDENTITY_CONFLICT: ['Account Could Not Be Resolved', 'Contact FitPod support to resolve your account.'],
  PROVIDER_PROVENANCE_UNVERIFIED: ['Account Could Not Be Resolved', 'Contact FitPod support to verify your account.'],
  ACCOUNT_INACTIVE: ['Account Inactive', 'Contact FitPod support for help with your account.'],
  ACCOUNT_REAUTHENTICATION_REQUIRED: ['Verify Your Account', 'Enter the password for your current FitPod account.'],
  CUSTOMER_ACCOUNT_REQUIRED: ['Customer Account Required', 'Use an active FitPod customer account.'],
  INVALID_PROVIDER_CREDENTIAL: ['Sign-In Expired or Invalid', 'Start a new sign-in and try again.'],
  INVALID_OR_REPLAYED_CREDENTIAL: ['Sign-In Expired or Invalid', 'Start a new sign-in and try again.'],
  DIRECT_SOCIAL_AUTH_DISABLED: ['Sign-In Unavailable', 'Direct social sign-in is currently disabled.'],
  PROVIDER_UNAVAILABLE: ['Sign-In Unavailable', 'Sign-in is temporarily unavailable. Try again shortly.'],
  PROVIDER_NOT_CONFIGURED: ['Sign-In Unavailable', 'This sign-in method is currently unavailable.'],
  CUSTOMER_PROVISIONING_UNAVAILABLE: ['Registration Unavailable', 'New social accounts cannot be created yet.'],
  UNSUPPORTED_PROVIDER_TOKEN: ['Sign-In Unavailable', 'This sign-in method is unavailable on this device.'],
  NETWORK_ERROR: ['Connection Error', 'Check your connection and try again.'],
  RATE_LIMITED: ['Too Many Attempts', 'Wait a minute and try again.'],
};

export class DirectSocialError extends Error {
  constructor(code) {
    super('Direct social sign-in could not be completed.');
    this.code = code;
  }
}

export function directSocialFeedback(error) {
  if (error?.code === 'PROVIDER_PROFILE_INCOMPLETE') {
    return ['Registration Unavailable', 'A verified Google email and profile name are required.'];
  }
  return typeof error?.code === 'string' && Object.hasOwn(messages, error.code) ? messages[error.code]
    : ['Sign-In Failed', 'FitPod could not complete sign-in. Try again.'];
}

// SDK bindings are supplied by the isolated caller. This module imports no native SDK or API configuration.
export function createGoogleSdkAdapter(googleOneTap) {
  return async nonce => {
    if (typeof googleOneTap?.presentExplicitSignIn !== 'function') {
      throw new DirectSocialError('UNSUPPORTED_PROVIDER_TOKEN');
    }
    const result = await googleOneTap.presentExplicitSignIn({ nonce });
    if (result?.type === 'cancelled') return { status: 'cancelled' };
    if (result?.type !== 'success' || typeof result.data?.idToken !== 'string' ||
        !COMPACT_JWT.test(result.data.idToken)) throw new DirectSocialError('UNSUPPORTED_PROVIDER_TOKEN');
    return { status: 'success', token: result.data.idToken };
  };
}

export function createIsolatedMobileAuth({ post, google, ensureProvider = () => {}, linking = false }) {
  if ([post, google].some(dependency => typeof dependency !== 'function')) {
    throw new TypeError('Isolated mobile authentication requires explicit transport and SDK adapters.');
  }

  async function exchange(path, body) {
    const step = path === '/api/auth/google/nonce' ? 'nonce_request' : 'backend_google_auth';
    if (path.includes('/facebook')) return exchangeRequest(path, body);
    return exchangeRequest(path, body, step);
  }

  async function exchangeRequest(path, body, step = 'social_auth') {
    let response;
    logSocialDiagnostic('request_sent', { step });
    try {
      response = await post(path, body);
    } catch {
      logSocialDiagnostic('request_failed', { step, errorCode: 'NETWORK_ERROR' });
      throw new DirectSocialError('NETWORK_ERROR');
    }
    const result = await response.json().catch(() => null);
    const responseCode = typeof result?.data?.code === 'string' ? result.data.code : null;
    logSocialDiagnostic('response_received', {
      step,
      status: Number.isInteger(response.status) ? response.status : null,
      errorCode: response.ok && result?.success === true ? null : responseCode || (response.status === 429 ? 'RATE_LIMITED' : 'EXCHANGE_FAILED'),
    });
    if (!response.ok || result?.success !== true) {
      const code = responseCode;
      const known = typeof code === 'string' && (Object.hasOwn(messages, code) || code === 'PROVIDER_PROFILE_INCOMPLETE');
      throw new DirectSocialError(known ? code : response.status === 429 ? 'RATE_LIMITED' : 'EXCHANGE_FAILED');
    }
    return result.data;
  }

  async function runProvider(getCredential, nonce) {
    try {
      const result = await getCredential(nonce);
      logSocialDiagnostic('native_sign_in_result', { resultCode: result?.status || 'unknown' });
      return result;
    } catch (error) {
      logSocialDiagnostic('native_sign_in_failed', {
        errorCode: error instanceof DirectSocialError ? error.code : 'SDK_FAILED',
      });
      if (error instanceof DirectSocialError) throw error;
      throw new DirectSocialError('SDK_FAILED');
    }
  }

  return {
    post,
    async signIn(provider, isCurrent) {
      if (!isCurrent()) return { status: 'cancelled' };
      if (provider !== 'google') throw new DirectSocialError('UNSUPPORTED_PROVIDER_TOKEN');
      ensureProvider(provider);
      const challenge = await exchange('/api/auth/google/nonce');
      if (typeof challenge?.nonce !== 'string' || !NONCE_FORMAT.test(challenge.nonce) ||
          typeof challenge?.nonceProof !== 'string' || !NONCE_FORMAT.test(challenge.nonceProof) ||
          challenge.nonce === challenge.nonceProof) throw new DirectSocialError('EXCHANGE_FAILED');
      if (!isCurrent()) return { status: 'cancelled' };
      const result = await runProvider(google, challenge.nonce);
      if (!isCurrent() || result?.status === 'cancelled') return { status: 'cancelled' };
      const validCredential = typeof result?.token === 'string' && result.token.length <= 32768 && COMPACT_JWT.test(result.token);
      if (result?.status !== 'success' || !validCredential) throw new DirectSocialError('UNSUPPORTED_PROVIDER_TOKEN');
      const body = { idToken: result.token, nonceProof: challenge.nonceProof };
      const session = await exchange(`/api/auth/${provider}`, body);
      if (!isCurrent()) return { status: 'cancelled' };
      if (linking && session?.linked === true) return { status: 'linked' };
      if (linking) throw new DirectSocialError('EXCHANGE_FAILED');
      if (typeof session?.token !== 'string' || !COMPACT_JWT.test(session.token) ||
          session.token === result.token || typeof session.user?.id !== 'string' || !session.user.id ||
          session.user.userType !== 'CUSTOMER') throw new DirectSocialError('EXCHANGE_FAILED');
      return { status: 'success', token: session.token, user: session.user };
    },
  };
}

// The caller supplies transport and public app identifiers. The native debug build
// also has to opt in before it can initialize the provider.
export function createNativeAndroidSocialAuth({
  post, platform, bridge, googleClientId, linking,
}) {
  const resultCodes = {
    disabled: 'DIRECT_SOCIAL_AUTH_DISABLED',
    notConfigured: 'PROVIDER_NOT_CONFIGURED',
    unsupported: 'UNSUPPORTED_PROVIDER_TOKEN',
  };

  function unwrap(result, tokenField) {
    if (result?.type === 'cancelled') return { status: 'cancelled' };
    if (result?.type === 'success') return { status: 'success', token: result[tokenField] };
    const code = typeof result?.type === 'string' && Object.hasOwn(resultCodes, result.type)
      ? resultCodes[result.type] : 'SDK_FAILED';
    throw new DirectSocialError(code);
  }

  return createIsolatedMobileAuth({
    post,
    linking,
    ensureProvider() {
      if (platform !== 'android' || typeof bridge?.signInGoogle !== 'function') {
        throw new DirectSocialError('UNSUPPORTED_PROVIDER_TOKEN');
      }
      try {
        if (bridge.providerAuthAllowed() !== true) throw new DirectSocialError('DIRECT_SOCIAL_AUTH_DISABLED');
      } catch (error) {
        if (error instanceof DirectSocialError) throw error;
        throw new DirectSocialError('SDK_FAILED');
      }
      if (typeof googleClientId !== 'string' || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
        throw new DirectSocialError('PROVIDER_NOT_CONFIGURED');
      }
    },
    async google(nonce) {
      const result = await bridge.signInGoogle(nonce, googleClientId);
      logSocialDiagnostic('native_bridge_result', { resultCode: result?.type || 'unknown' });
      return unwrap(result, 'idToken');
    },
  });
}
