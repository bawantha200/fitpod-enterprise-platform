import React, { useSyncExternalStore } from 'react';
import { Alert, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Text from './AppText';
import ScreenHeader from './CafeScreenHeader';
import { COLORS } from '../../constants/cafeTheme';
import { cafeCartStore } from '../../store/cafeCartStore';
import { recoveryWarning, recoverySaveWarning } from '../../viewmodels/useCafeReviewPaymentViewModel';

export default function CafeCheckoutRecovery({ children, navigation, orders = false, canDiscard = false }) {
  const recovery = useSyncExternalStore(cafeCartStore.subscribe, cafeCartStore.recovery, cafeCartStore.recovery);
  if (!recovery) return children ?? null;
  const warning = recovery.failed ? recoverySaveWarning : recoveryWarning;

  const discard = () => Alert.alert('Discard saved cart?',
    'Check My Orders first. This empties your cart without cancelling any order. Ordering again could create a duplicate.',
    [{ text:'Keep cart', style:'cancel' },
      { text:'Discard cart', style:'destructive', onPress:() => cafeCartStore.discardUnresolved(recovery) }]);
  const notice = (
    <View className="mx-5 my-3 rounded-xl border border-amber-400 p-4">
      <Text accessibilityRole="alert" className="text-sm text-amber-200">{warning}</Text>
      {(!orders || canDiscard) && (
        <TouchableOpacity accessibilityRole="button" className="py-3"
          onPress={orders ? discard : () => navigation.navigate('CafeOrders')}>
          <Text className="font-bold text-[#B6FF00]">{orders ? 'Discard saved cart' : 'My Orders'}</Text>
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
