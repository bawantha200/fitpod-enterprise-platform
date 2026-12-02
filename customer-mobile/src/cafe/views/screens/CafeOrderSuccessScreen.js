/**
 * CafeOrderSuccessScreen.js  (View)
 * ------------------------------------------------------------------
 * Shown after an order was paid for (or confirmed for cash): a tick, a
 * receipt, and two buttons - track the order, or go back to the menu.
 * It receives the new order from the review screen (route.params.order).
 * Styled like the wallet "Wallet topped up" screen. The Android back
 * button goes to the menu instead of back into the payment.
 * ------------------------------------------------------------------
 */
import React, { useCallback } from 'react';
import { BackHandler, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Check } from 'lucide-react-native';

import Text from '../components/CafeText';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { DEV_PAYMENT_SIMULATION } from '../../constants/cafeConfig';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, PAYMENT_STATUS } from '../../models/cafeOrder';
import { formatPickup } from '../../models/cafeTime';

const ReceiptRow = ({ label, value, valueColor = COLORS.WHITE }) => (
  <View className="mb-4 flex-row items-center justify-between">
    <Text className="text-sm text-[#A0A0A0]">{label}</Text>
    <Text className="text-sm font-semibold flex-1 text-right ml-4" style={{ color: valueColor }}>
      {value}
    </Text>
  </View>
);

const CafeOrderSuccessScreen = ({ navigation, route }) => {
  const order = route?.params?.order;

  const goToMenu = useCallback(() => {
    navigation.reset({ index: 0, routes: [{ name: 'MainTabs', params: { screen: 'Cafe' } }] });
  }, [navigation]);

  // After "Track order", Back from the tracking screen returns to the menu.
  const goToTracking = () => {
    navigation.reset({
      index: 1,
      routes: [{ name: 'MainTabs', params: { screen: 'Cafe' } }, { name: 'CafeOrderTracking', params: { orderId: order.id } }],
    });
  };

  // Android back button -> menu (not back into the payment)
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        goToMenu();
        return true;
      });
      return () => subscription.remove();
    }, [goToMenu])
  );

  if (!order) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }}>
        <Text className="text-[#A0A0A0] text-sm px-6 mt-6">This order could not be found.</Text>
        <TouchableOpacity className="mx-6 mt-4 h-12 rounded-xl bg-[#B6FF00] items-center justify-center" onPress={goToMenu} accessibilityRole="button">
          <Text className="text-black font-bold text-sm">Back to menu</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const isPaid = order.paymentStatus === PAYMENT_STATUS.PAID;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingTop: 48, paddingBottom: 30 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Badge */}
        <View className="mb-7 h-[92px] w-[92px] items-center justify-center rounded-full bg-[#B6FF00]/15">
          <View className="h-[68px] w-[68px] items-center justify-center rounded-full bg-[#B6FF00]">
            <Check size={34} color={COLORS.BACKGROUND} strokeWidth={3} />
          </View>
        </View>

        <Text className="text-center text-[28px] font-extrabold text-white" accessibilityRole="header">
          {isPaid ? 'Payment successful!' : 'Order placed!'}
        </Text>
        <Text className="mt-3 text-center text-sm text-[#A0A0A0]">
          {isPaid ? 'Your order is with the FitPod Cafe now.' : `Pay ${formatPrice(order.total)} at the counter when you collect it.`}
        </Text>

        {/* Receipt */}
        <View className="mt-9 w-full rounded-[24px] border border-[#292929] bg-[#111111] p-6">
          <Text className="text-center text-xs font-extrabold tracking-[2px] text-[#A0A0A0]">{isPaid ? 'AMOUNT PAID' : 'TO PAY AT THE COUNTER'}</Text>
          <Text className="mt-4 text-center text-[36px] font-extrabold" style={{ color: COLORS.GREEN }}>
            {formatPrice(order.total)}
          </Text>

          <View className="my-6 h-px bg-[#292929]" />

          <ReceiptRow label="Order" value={order.orderNumber} />
          <ReceiptRow label="Payment" value={PAYMENT_METHOD_LABELS[order.paymentMethod]} />
          <ReceiptRow label="Status" value={isPaid ? 'Successful' : 'Pay at the counter'} valueColor={COLORS.GREEN} />
          <ReceiptRow label="Pickup" value={formatPickup(order.pickupAt)} />
        </View>
      </ScrollView>

      {/* Footer */}
      <View className="border-t border-[#222222] bg-black px-6 pb-3 pt-4">
        <TouchableOpacity className="items-center justify-center rounded-2xl bg-[#B6FF00] py-4" onPress={goToTracking} activeOpacity={0.85} accessibilityRole="button">
          <Text className="text-base font-extrabold text-black">Track order</Text>
        </TouchableOpacity>
        <TouchableOpacity className="mt-3 items-center justify-center rounded-2xl border border-[#303030] py-4" onPress={goToMenu} activeOpacity={0.85} accessibilityRole="button">
          <Text className="text-base font-bold text-white">Back to menu</Text>
        </TouchableOpacity>
        {DEV_PAYMENT_SIMULATION && order.paymentMethod === PAYMENT_METHODS.ONLINE && (
          <Text className="mt-3 text-center text-[11px] text-[#777777]">Demo receipt · For interaction preview only</Text>
        )}
      </View>
    </SafeAreaView>
  );
};

export default CafeOrderSuccessScreen;
