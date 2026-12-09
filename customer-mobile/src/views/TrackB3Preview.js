import '../../global.css';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { createNativeAndroidSocialAuth } from '../services/directSocialAuth';
import { IsolatedSessionBoundary } from '../viewmodels/AuthSessionProvider';
import LoginScreen from './screens/LoginScreen';

const session = {
  token: 'synthetic.fitpod.session',
  user: { id: 'track-b3-preview', name: 'Preview Customer', userType: 'CUSTOMER' },
};
const storageKey = 'fitpod.track_b41.mock_session';
const scenarios = ['Success', 'Loading', 'Cancelled', 'Invalid credential', 'Linking required',
  'Onboarding blocked', 'Unsupported token', 'Disabled', 'Network failure'];
const responseCodes = {
  'Invalid credential': [401, 'INVALID_PROVIDER_CREDENTIAL'],
  'Linking required': [409, 'ACCOUNT_LINKING_REQUIRED'],
  'Onboarding blocked': [422, 'PROVIDER_PROFILE_INCOMPLETE'],
  Disabled: [503, 'DIRECT_SOCIAL_AUTH_DISABLED'],
};

export function createPreviewAuth(scenario = 'Success') {
  let attempts = 0;
  let challenge;
  let googleCredential;
  let facebookCredential;
  const respond = (status, data) => ({
    status, ok: status === 200, json: async () => ({ success: status === 200, data }),
  });
  return createNativeAndroidSocialAuth({
    platform: 'android',
    googleClientId: 'fixture.apps.googleusercontent.com',
    facebookAppId: '1',
    facebookClientToken: 'fixture-client-token',
    bridge: {
      providerAuthAllowed: () => true,
      async signInGoogle(nonce) {
        if (nonce !== challenge?.nonce) return { type: 'failed' };
        if (scenario === 'Cancelled') return { type: 'cancelled' };
        if (scenario === 'Loading') await new Promise(resolve => setTimeout(resolve, 4500));
        googleCredential = `synthetic.google.${++attempts}`;
        return { type: 'success', idToken: googleCredential };
      },
      async signInFacebook() {
        if (scenario === 'Cancelled') return { type: 'cancelled' };
        if (scenario === 'Unsupported token') return { type: 'success', accessToken: 'synthetic.facebook.limited' };
        if (scenario === 'Loading') await new Promise(resolve => setTimeout(resolve, 4500));
        facebookCredential = `synthetic-facebook-${++attempts}`;
        return { type: 'success', accessToken: facebookCredential };
      },
    },
    async post(path, body) {
      if (scenario === 'Network failure') throw new Error('Synthetic transport failure');
      if (scenario === 'Disabled') return respond(503, { code: responseCodes.Disabled[1] });
      if (path === '/api/auth/google/nonce') {
        const attempt = String(++attempts);
        challenge = { nonce: attempt.padStart(43, 'A'), nonceProof: attempt.padStart(43, 'B') };
        googleCredential = undefined;
        return respond(200, challenge);
      }
      if (path === '/api/auth/google' && googleCredential &&
          body?.idToken === googleCredential && body.nonceProof === challenge?.nonceProof) {
        googleCredential = undefined;
        challenge = undefined;
        const failure = responseCodes[scenario];
        return failure ? respond(failure[0], { code: failure[1] }) : respond(200, session);
      }
      if (path === '/api/auth/facebook' && facebookCredential && body?.accessToken === facebookCredential) {
        facebookCredential = undefined;
        const failure = responseCodes[scenario];
        return failure ? respond(failure[0], { code: failure[1] }) : respond(200, session);
      }
      if (path === '/api/auth/login' && body?.email === 'preview@example.invalid' && body.password === 'preview-only') {
        return respond(200, session);
      }
      return respond(401, { code: 'INVALID_OR_REPLAYED_CREDENTIAL' });
    },
  });
}

export default function TrackB3Preview() {
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const scenario = scenarios[scenarioIndex];
  const isolatedAuth = useMemo(() => createPreviewAuth(scenario), [scenario]);
  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const androidModule = Platform.OS === 'android' && requireOptionalNativeModule('FitPodSocialAuth');
  const providerDisabled = androidModule?.providerAuthAllowed?.() === false;

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(storageKey).then(token => {
      if (active && token === session.token) setUser(session.user);
    }).catch(() => {
      if (active) Alert.alert('Mock storage unavailable');
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  async function establishSession(token, customer) {
    if (token !== session.token || customer?.id !== session.user.id) throw new Error('Unexpected preview session');
    await SecureStore.setItemAsync(storageKey, token);
    if (await SecureStore.getItemAsync(storageKey) !== token) throw new Error('Could not verify mock storage');
    setUser(session.user);
  }

  async function signOut() {
    try {
      await SecureStore.deleteItemAsync(storageKey);
      setUser(null);
    } catch {
      Alert.alert('Could not clear mock session');
    }
  }

  return (
    <SafeAreaProvider>
      <View className="flex-1 bg-[#090909]">
        <Text style={{ color: '#fff', textAlign: 'center', padding: 12 }}>
          Track B.3 preview · Mock providers and API · Android module {androidModule ? 'linked' : 'unavailable'}
          {providerDisabled ? ' · Native provider auth disabled' : ''}
        </Text>
        {restoring ? (
          <Text className="text-center text-white">Restoring mock session</Text>
        ) : user ? (
          <TouchableOpacity className="p-4" onPress={signOut}>
            <Text className="text-center text-white">Signed in as {user.name}. Return to login</Text>
          </TouchableOpacity>
        ) : (
          <IsolatedSessionBoundary establishSession={establishSession}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setScenarioIndex(index => (index + 1) % scenarios.length)}>
              <Text style={{ color: '#C6FF4A', textAlign: 'center', padding: 8 }}>Mock scenario: {scenario}</Text>
            </TouchableOpacity>
            <LoginScreen isolatedAuth={isolatedAuth} navigation={{
              navigate: () => Alert.alert('Preview', 'Registration is outside this sign-in preview.'),
              goBack: () => {},
            }} />
          </IsolatedSessionBoundary>
        )}
      </View>
    </SafeAreaProvider>
  );
}
