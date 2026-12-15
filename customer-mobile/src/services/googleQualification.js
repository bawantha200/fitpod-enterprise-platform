import { createNativeAndroidSocialAuth } from './directSocialAuth';

const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const sessionKey = 'fitpod.track-b42.jwt';

export async function qualifyGoogleSession(bridge, isCurrent, secureStore, onStage = () => {}) {
  if (!bridge?.googleQualificationAllowed?.()) throw new Error('Qualification build required.');

  async function post(path, body = {}) {
    const response = await bridge.postGoogleQualification(path, JSON.stringify(body));
    if (!response?.status) throw new Error('Qualification server unavailable.');
    return { ok: response.status >= 200 && response.status < 300, status: response.status,
      json: async () => JSON.parse(response.body) };
  }

  async function requireRejection(body) {
    const response = await post('/api/auth/google', body);
    if (response.status !== 401 || (await response.json()).data?.code !== 'INVALID_OR_REPLAYED_CREDENTIAL') {
      throw new Error('Qualification rejection check failed.');
    }
  }

  onStage('config');
  const config = await post('/qualification/config');
  const settings = await config.json();
  if (!config.ok || settings.success !== true) throw new Error('Qualification configuration unavailable.');
  let probesPassed = false;
  const qualification = createNativeAndroidSocialAuth({
    platform: 'android', googleClientId: settings.data?.webClientId,
    bridge: { providerAuthAllowed: () => bridge.googleQualificationAllowed(),
      async signInGoogle(nonce, clientId) {
        onStage('google');
        return bridge.signInGoogle(nonce, clientId);
      } },
    async post(path, body) {
      if (path === '/api/auth/google/nonce') {
        onStage('challenge');
        return post(path);
      }
      if (path !== '/api/auth/google') throw new Error('Qualification provider unavailable.');
      onStage('exchange');
      const unknownProof = body.nonceProof === 'A'.repeat(43) ? 'B'.repeat(43) : 'A'.repeat(43);
      await requireRejection({ idToken: body.idToken, nonceProof: unknownProof });
      const other = await post('/api/auth/google/nonce');
      const { data } = await other.json();
      if (!other.ok || typeof data?.nonceProof !== 'string' || !proofPattern.test(data.nonceProof) ||
          data.nonceProof === body.nonceProof) throw new Error('Qualification challenge unavailable.');
      await requireRejection({ idToken: body.idToken, nonceProof: data.nonceProof });
      if (!isCurrent()) throw new Error('Qualification attempt ended.');
      const response = await post(path, body);
      if (response.ok) {
        await requireRejection(body);
        probesPassed = true;
      }
      return response;
    },
  });
  const result = await qualification.signIn('google', isCurrent);
  if (result.status === 'cancelled') return result;
  if (!probesPassed) throw new Error('Qualification probes did not finish.');
  onStage('secureStore');
  try {
    await secureStore.setItemAsync(sessionKey, result.token);
    const storedToken = await secureStore.getItemAsync(sessionKey);
    if (storedToken !== result.token) throw new Error('Isolated SecureStore round trip failed.');
    const session = await post('/qualification/session', { token: storedToken });
    if (!session.ok || (await session.json()).data?.qualificationSession !== true) {
      throw new Error('Isolated session verification failed.');
    }
  } finally {
    await secureStore.deleteItemAsync(sessionKey);
  }
  return { status: 'success', secureStoreVerified: true };
}
