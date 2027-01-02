import './global.css';
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AuthSessionProvider, useAuthSession } from './src/viewmodels/AuthSessionProvider';
import CustomerChatbotHost from './src/features/chatbot/views/CustomerChatbotHost';
import { ACCESS_DEMO, API_BASE_URL } from './src/config/api';

const AppContent = () => {
  const navigation = React.useRef(null);
  const [checkout, setCheckout] = React.useState(false);
  const updateRoute = () => setCheckout(['CafeOrders', 'CafeOrderTracking', 'CafeOrderSuccess', 'CafeCart', 'CafeReviewPayment', 'Wallet', 'WalletHistory', 'PaymentSuccess', 'ReviewPayment', 'Payment', 'BookingReceipt', 'BookingDetails', 'AccessPass'].includes(navigation.current?.getCurrentRoute()?.name));
  const { status, startupError, retryInitialization } = useAuthSession();

  if (status === 'checking') {
    return (
      <View className="flex-1 items-center justify-center bg-[#090909]">
        <ActivityIndicator size="large" color="#C6F135" />
        <Text className="mt-4 text-sm text-gray-400">Restoring your session…</Text>
      </View>
    );
  }

  if (status === 'unavailable') {
    return (
      <View className="flex-1 items-center justify-center bg-[#090909] px-8">
        <Text className="text-center text-base font-semibold text-white">Unable to verify your session</Text>
        <Text className="mt-2 text-center text-sm text-gray-400">
          Check your connection and try again. You will stay signed in while we reconnect.
        </Text>
        <TouchableOpacity onPress={retryInitialization} className="mt-5 rounded-xl bg-[#C6F135] px-5 py-3">
          <Text className="font-bold text-[#090909]">Try again</Text>
        </TouchableOpacity>
        {!!startupError && <Text accessibilityRole="alert" className="mt-3 text-center text-xs text-gray-500">{startupError}</Text>}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer ref={navigation} onReady={updateRoute} onStateChange={updateRoute}>
        <AppNavigator />
      </NavigationContainer>
      {!checkout && <CustomerChatbotHost />}
    </View>
  );
};

const App = () => (
  <SafeAreaProvider>
    <AuthSessionProvider>
      <AppContent />
    </AuthSessionProvider>
  </SafeAreaProvider>
);

function AccessRehearsal() {
  const [state, setState] = React.useState('Checking isolated HTTPS');
  React.useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let mounted = true;
    (async () => {
      try {
        const response = await fetch(API_BASE_URL + '/health', { signal: controller.signal, redirect: 'error' });
        if (!response.ok || (await response.json()).isolated !== true) throw Error();
        if (mounted) setState('ready');
      } catch {
        if (mounted) setState('Isolated HTTPS unavailable. Check USB forwarding and APK certificate trust.');
      } finally { clearTimeout(timer); }
    })();
    return () => { mounted = false; clearTimeout(timer); controller.abort(); };
  }, []);
  if (state === 'ready') return <App />;
  return <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}><Text>{state}</Text></View>;
}

export default ACCESS_DEMO ? AccessRehearsal : App;
