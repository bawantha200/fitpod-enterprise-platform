import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Mail, Lock, Eye, EyeOff } from 'lucide-react-native';
import { API_BASE_URL } from '../../config/api';
import { useAuthSession } from '../../viewmodels/AuthSessionProvider';
import { isAuthSessionRevisionCurrent, reserveAuthSessionRevision } from '../../services/authSessionService';
import { directSocialFeedback } from '../../services/directSocialAuth';
import { nativeCustomerAuth } from '../../services/nativeCustomerAuth';

const LoginScreen = ({ navigation, isolatedAuth }) => {
  const { establishSession } = useAuthSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeProvider, setActiveProvider] = useState(null);
  const loginInProgress = useRef(false);
  const mounted = useRef(true);
  const isBusy = isLoading || Boolean(activeProvider);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const showMessage = (title, message) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}\n\n${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleLogin = async () => {
    if (loginInProgress.current) return;
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail || !password) {
      showMessage('Missing Details', 'Please enter your email and password.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      showMessage('Invalid Email', 'Please enter a valid email address.');
      return;
    }

    const revision = reserveAuthSessionRevision();
    loginInProgress.current = true;
    setIsLoading(true);

    try {
      const credentials = { email: normalizedEmail, password };
      const response = isolatedAuth
        ? await isolatedAuth.post('/api/auth/login', credentials)
        : await fetch(`${API_BASE_URL}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(credentials),
        });

      if (!mounted.current || !isAuthSessionRevisionCurrent(revision)) return;
      const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
        ? response.status
        : null;
      if (status !== null) console.info('[Auth] Password login HTTP status', status);

      if (!response.ok) {
        const messages = {
          400: 'Check your email and password and try again.',
          401: 'Invalid email or password.',
          403: 'Your account is not active. Please contact support.',
          429: 'Too many attempts. Please try again later.',
        };
        showMessage('Login Failed', messages[status] || 'FitPod could not sign you in. Please try again.');
        return;
      }

      const result = await response.json().catch(() => null);
      if (!mounted.current || !isAuthSessionRevisionCurrent(revision)) return;
      if (result?.success === false) {
        showMessage('Login Failed', 'FitPod could not sign you in. Please try again.');
        return;
      }

      const token = result?.data?.token;
      const user = result?.data?.user;
      if (result?.success !== true || typeof token !== 'string' || !token.trim()
        || !user || typeof user !== 'object' || Array.isArray(user)) {
        showMessage(
          'Login Failed',
          'Invalid authentication response from server.'
        );
        return;
      }

      await establishSession(token, user, rememberMe, revision);
    } catch {
      if (!mounted.current || !isAuthSessionRevisionCurrent(revision)) return;
      console.warn('[Auth] Request failed.', { operation: 'password_login' });
      showMessage(
        'Connection Error',
        'Unable to complete sign-in. Check your connection and try again.'
      );
    } finally {
      loginInProgress.current = false;
      if (mounted.current) setIsLoading(false);
    }
  };

  const handleSocialLogin = async provider => {
    if (loginInProgress.current) return;
    const revision = reserveAuthSessionRevision();
    const isCurrent = () => mounted.current && isAuthSessionRevisionCurrent(revision);
    const label = provider === 'google' ? 'Google' : 'Facebook';
    loginInProgress.current = true;
    setActiveProvider(provider);

    try {
      const result = await (isolatedAuth || nativeCustomerAuth()).signIn(provider, isCurrent);
      if (!isCurrent()) return;
      if (result.status === 'cancelled') {
        showMessage(`${label} Sign-In Cancelled`, 'You can try again whenever you are ready.');
        return;
      }

      await establishSession(result.token, result.user, true, revision);
    } catch (error) {
      if (!isCurrent()) return;
      const [title, message] = directSocialFeedback(provider, error);
      if (provider === 'facebook' && error?.code === 'PROVIDER_PROFILE_INCOMPLETE' && Platform.OS === 'android') {
        Alert.alert(title, message, [
          { text: 'Back to Sign In', style: 'cancel' },
          { text: 'Create FitPod Account', onPress: () => { if (isCurrent()) navigation.navigate('Registration'); } },
        ]);
      } else {
        showMessage(title, message);
      }
    } finally {
      loginInProgress.current = false;
      if (mounted.current) setActiveProvider(null);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#090909' }}>
      <StatusBar barStyle="light-content" backgroundColor="#090909" />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: 26,
            paddingBottom: 20,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand */}
          <View className="items-center mt-[55px] mb-[45px]">
            <View className="flex-row items-center">
              <View className="w-[10px] h-[10px] rounded-full bg-[#C6FF4A] mr-[9px]" />
              <Text className="text-white text-[42px] font-extrabold tracking-[-1.5px]">
                FitPod
              </Text>
            </View>
            <Text className="text-[#A0A0A0] text-[11px] tracking-[3px] mt-2">
              YOUR SPACE. YOUR PACE.
            </Text>
          </View>

          {/* Welcome */}
          <View className="mb-[30px]">
            <Text className="text-white text-[29px] font-bold mb-2">
              Welcome Back!
            </Text>
            <Text className="text-[#999999] text-sm leading-[21px]">
              Log in to continue your fitness journey.
            </Text>
          </View>

          {/* Credentials */}
          <View className="gap-5">
            {/* Email */}
            <View className="gap-[10px]">
              <Text className="text-white text-sm font-semibold">
                Email address
              </Text>
              <View className="flex-row items-center bg-[#171717] border border-[#303030] rounded-[14px] h-[58px] px-4">
                <View style={{ marginRight: 12 }}>
                  <Mail size={20} color="#AAAAAA" />
                </View>
                <TextInput
                  className="flex-1 text-white text-sm py-[10px]"
                  placeholder="you@example.com"
                  placeholderTextColor="#777777"
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  returnKeyType="next"
                />
              </View>
            </View>

            {/* Password */}
            <View className="gap-[10px]">
              <Text className="text-white text-sm font-semibold">Password</Text>
              <View className="flex-row items-center bg-[#171717] border border-[#303030] rounded-[14px] h-[58px] px-4">
                <View style={{ marginRight: 12 }}>
                  <Lock size={20} color="#AAAAAA" />
                </View>
                <TextInput
                  className="flex-1 text-white text-sm py-[10px]"
                  placeholder="Enter your password"
                  placeholderTextColor="#777777"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  returnKeyType="done"
                  onSubmitEditing={handleLogin}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  className="pl-[10px]"
                  activeOpacity={0.7}
                >
                  {showPassword ? (
                    <EyeOff size={22} color="#C6FF4A" />
                  ) : (
                    <Eye size={22} color="#C6FF4A" />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Remember & Forgot */}
          <View className="flex-row items-center justify-between mt-[22px] mb-7">
            <TouchableOpacity
              className="flex-row items-center"
              onPress={() => setRememberMe(!rememberMe)}
              activeOpacity={0.7}
            >
              <View
                className={`w-[19px] h-[19px] rounded-[5px] border justify-center items-center mr-[9px] ${
                  rememberMe
                    ? 'bg-[#C6FF4A] border-[#C6FF4A]'
                    : 'border-[#555555]'
                }`}
              >
                {rememberMe && (
                  <Text className="text-[#090909] text-[13px] font-bold">
                    ✓
                  </Text>
                )}
              </View>
              <Text className="text-[#B0B0B0] text-[13px]">Remember Me</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() =>
                showMessage(
                  'Forgot Password',
                  'Password recovery will be available soon.'
                )
              }
              activeOpacity={0.7}
            >
              <Text className="text-[#C6FF4A] text-[13px] font-semibold">
                Forgot Password?
              </Text>
            </TouchableOpacity>
          </View>

          {/* Login Button */}
          <TouchableOpacity
            className={`h-[58px] rounded-[15px] bg-[#C6FF4A] flex-row items-center justify-center ${
              isBusy ? 'opacity-60' : ''
            }`}
            onPress={handleLogin}
            activeOpacity={0.8}
            disabled={isBusy}
          >
            <Text className="text-[#090909] text-base font-bold">
              {isLoading ? 'Please wait...' : 'Login'}
            </Text>
            {!isLoading && (
              <Text className="text-[#090909] text-xl font-bold absolute right-[22px]">
                →
              </Text>
            )}
          </TouchableOpacity>

          {/* Divider */}
          <View className="flex-row items-center my-7">
            <View className="flex-1 h-px bg-[#303030]" />
            <Text className="text-[#888888] text-xs mx-[15px]">
              or continue with
            </Text>
            <View className="flex-1 h-px bg-[#303030]" />
          </View>

          {/* Social Buttons */}
          <View className="gap-[14px]">
            <TouchableOpacity
              className={`h-14 rounded-[14px] border border-[#303030] bg-[#171717] flex-row items-center justify-center ${activeProvider === 'google' ? 'opacity-60' : ''}`}
              onPress={() => handleSocialLogin('google')}
              disabled={isBusy}
              activeOpacity={0.7}
            >
              {activeProvider === 'google' ? (
                <ActivityIndicator color="#C6FF4A" style={{ marginRight: 10 }} />
              ) : (
                <Text className="text-white text-[19px] font-bold mr-[13px]">G</Text>
              )}
              <Text className="text-white text-sm font-semibold">
                {activeProvider === 'google' ? 'Connecting to Google...' : 'Continue with Google'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              className="h-14 rounded-[14px] border border-[#303030] bg-[#171717] flex-row items-center justify-center"
              onPress={() => handleSocialLogin('facebook')}
              disabled={isBusy}
              activeOpacity={0.7}
            >
              {activeProvider === 'facebook' ? (
                <ActivityIndicator color="#C6FF4A" style={{ marginRight: 10 }} />
              ) : (
                <Text className="text-white text-[22px] font-bold mr-[13px]">f</Text>
              )}
              <Text className="text-white text-sm font-semibold">
                {activeProvider === 'facebook' ? 'Connecting to Facebook...' : 'Continue with Facebook'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Sign Up */}
          <View className="flex-row items-center justify-center mt-[30px]">
            <Text className="text-[#999999] text-sm mr-[6px]">
              Don't have an account?
            </Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('Registration')}
              disabled={isBusy}
              activeOpacity={0.7}
            >
              <Text className="text-[#C6FF4A] text-sm font-bold">Sign Up</Text>
            </TouchableOpacity>
          </View>

          {/* Home Indicator */}
          <View className="items-center mt-[35px]">
            <View className="w-[110px] h-[5px] rounded-full bg-white" />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default LoginScreen;
