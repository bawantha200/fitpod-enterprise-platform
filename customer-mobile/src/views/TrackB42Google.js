import React, { useEffect, useRef, useState } from 'react';
import { Button, Text } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { qualifyGoogleSession } from '../services/googleQualification';

const failureMessages = {
  config: 'FitPod could not reach the local qualification service.',
  challenge: 'FitPod could not start a local sign-in challenge.',
  google: 'Google did not return a usable ID token. Try again with the approved test account.',
  exchange: 'FitPod did not complete the Google token exchange. Check the local qualification service.',
  secureStore: 'FitPod could not verify the isolated session through SecureStore.',
};

export default function TrackB42Google() {
  const bridge = requireOptionalNativeModule('FitPodSocialAuth');
  const enabled = bridge?.googleQualificationAllowed?.() === true;
  const mounted = useRef(true);
  const inProgress = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function signIn() {
    if (!enabled || inProgress.current) return;
    inProgress.current = true;
    setBusy(true);
    setStatus('');
    let stage = 'config';
    try {
      const result = await qualifyGoogleSession(bridge, () => mounted.current, SecureStore, value => { stage = value; });
      if (mounted.current) setStatus(result.status === 'success'
        ? 'Google qualified. Nonce, replay protection and the SecureStore session round trip passed. The test session was cleared.'
        : 'Google sign-in cancelled.');
    } catch (error) {
      if (mounted.current) setStatus(error?.code === 'INVALID_OR_REPLAYED_CREDENTIAL'
        ? 'FitPod could not use this sign-in challenge. Tap Continue with Google again and select your saved test account.'
        : failureMessages[stage]);
    } finally {
      inProgress.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#fff' }}>
        <Text accessibilityRole="header" style={{ fontSize: 22 }}>Track B.4.2 Google qualification</Text>
        <Text>{enabled ? 'Google-only build · local isolated FitPod service' : 'Google qualification is disabled in this build.'}</Text>
        <Button title={busy ? 'Checking Google sign-in…' : 'Continue with Google'} disabled={!enabled || busy} onPress={signIn} />
        {status ? <Text accessibilityLiveRegion="polite">{status}</Text> : null}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
