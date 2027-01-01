import React, { useSyncExternalStore } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { cafeCartStore } from '../../store/cafeCartStore';
import { COLORS } from '../../constants/cafeTheme';
import Text from './AppText';
import ScreenHeader from './CafeScreenHeader';
import CafeCheckoutRecovery from './CafeCheckoutRecovery';

export default function CafeCartAvailability(props) {
  const { orders, navigation } = props;
  const state = useSyncExternalStore(cafeCartStore.subscribe, cafeCartStore.availability);
  if (state === 'ready') return <CafeCheckoutRecovery {...props} />;

  const notice = (
    <View className="mx-5 my-3 rounded-xl border border-amber-400 p-4">
      <Text accessibilityRole="alert" className="text-sm text-amber-200">
        {state === 'malformed' ? 'Your saved checkout is damaged. Check My Orders and contact support before ordering again.' :
          state === 'unsaved' ? 'Your cart changes could not be saved safely. Checkout is unavailable. Retry saving. If this continues, check My Orders and contact support before leaving this screen.' :
          state === 'loading' ? 'Checking your saved cart…' :
          'Your saved cart is unavailable. A previous order may exist. Check My Orders before trying again.'}
      </Text>
      {state !== 'loading' && (
        <TouchableOpacity accessibilityRole="button" className="py-3" onPress={state === 'unsaved' ? cafeCartStore.retrySave : cafeCartStore.retryRestore}>
          <Text className="font-bold text-[#B6FF00]">{state === 'unsaved' ? 'Retry saving cart' : 'Retry loading cart'}</Text>
        </TouchableOpacity>
      )}
      {!orders && (
        <TouchableOpacity accessibilityRole="button" className="py-3" onPress={() => navigation.navigate('CafeOrders')}>
          <Text className="font-bold text-[#B6FF00]">My Orders</Text>
        </TouchableOpacity>
      )}
    </View>
  );
  if (orders) return notice;
  return (
    <SafeAreaView style={{ flex:1, backgroundColor:COLORS.BACKGROUND }}>
      <ScreenHeader title="Checkout" onBack={navigation.goBack} />
      {notice}
    </SafeAreaView>
  );
}
