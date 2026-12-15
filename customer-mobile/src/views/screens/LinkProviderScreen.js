import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { directSocialFeedback } from '../../services/directSocialAuth';
import { nativeCustomerAuth } from '../../services/nativeCustomerAuth';
import { getStoredAuthToken } from '../../services/authSessionService';

export default function LinkProviderScreen({ navigation }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const submitting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  async function link(provider) {
    if (!password || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const token = await getStoredAuthToken();
      if (!token) throw new Error('FitPod session unavailable');
      const result = await nativeCustomerAuth({ token, password }).signIn(provider, () => active.current);
      if (result.status === 'linked' && active.current) {
        Alert.alert('Account Linked', 'You can now use this provider to sign in to your FitPod account.');
        navigation.goBack();
      }
    } catch (error) {
      if (active.current) Alert.alert(...directSocialFeedback(provider, error));
    } finally {
      submitting.current = false;
      if (active.current) { setPassword(''); setBusy(false); }
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-[#090909] px-6 pt-8">
      <TouchableOpacity onPress={() => navigation.goBack()} disabled={busy}>
        <Text className="text-[#C6FF4A]">Back</Text>
      </TouchableOpacity>
      <Text className="mt-8 text-2xl font-bold text-white">Link a sign-in provider</Text>
      <Text className="mt-3 text-gray-300">Enter your FitPod password, then choose the provider account to link.</Text>
      <TextInput className="mt-6 rounded-xl bg-[#171717] p-4 text-white" accessibilityLabel="FitPod password"
        placeholder="FitPod password" placeholderTextColor="#999" secureTextEntry autoCapitalize="none"
        autoComplete="current-password" editable={!busy} value={password} onChangeText={setPassword} />
      {['google', 'facebook'].map(provider => (
        <TouchableOpacity key={provider} className="mt-4 rounded-xl bg-[#171717] p-4"
          disabled={busy || !password} onPress={() => link(provider)}>
          <Text className="text-[#C6FF4A]">{busy ? 'Linking…' : `Link ${provider === 'google' ? 'Google' : 'Facebook'}`}</Text>
        </TouchableOpacity>
      ))}
    </SafeAreaView>
  );
}
