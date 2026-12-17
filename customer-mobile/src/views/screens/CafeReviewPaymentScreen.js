/**
 * CafeReviewPaymentScreen.js  (View)
 * ------------------------------------------------------------------
 * Reviews and confirms a Module 04 order. Payment-method selection is
 * passed as context; payment is handled separately.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Text from '../components/AppText';
import ScreenHeader from '../components/CafeScreenHeader';
import useCafeReviewPaymentViewModel from '../../viewmodels/useCafeReviewPaymentViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { PAYMENT_METHOD_LABELS } from '../../models/cafeOrder';
import { formatPickup } from '../../models/cafeTime';

/** One "label ..... value" row of the details card. */
const DetailRow = ({ label, value, valueColor = COLORS.WHITE }) => (
  <View className="flex-row items-start justify-between py-1.5">
    <Text className="text-sm text-[#A0A0A0]">{label}</Text>
    <Text className="text-sm font-semibold flex-1 text-right ml-4" style={{ color: valueColor }}>
      {value}
    </Text>
  </View>
);

const CafeReviewPaymentScreen = ({ navigation, route }) => {
  const vm = useCafeReviewPaymentViewModel(route?.params);

  const handleConfirm = async () => {
    const order = await vm.confirmOrder();
    if (order) navigation.replace('CafeOrderSuccess', { order });
  };

  // Opened without the details it needs (should not happen): explain and go back.
  if (!route?.params || vm.lines.length === 0) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }}>
        <ScreenHeader title="Review order" onBack={navigation.goBack} />
        <Text className="text-[#A0A0A0] text-sm px-5 mt-4">There is no order to confirm. Please go back to your cart.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="Review order" onBack={navigation.goBack} />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <Text className="text-sm text-[#A0A0A0] mt-1 mb-6">Confirm the order details. Payment is handled separately.</Text>

        {/* Amount */}
        <View className="rounded-[24px] bg-[#B6FF00] p-6">
          <Text className="text-xs font-extrabold tracking-[2px]" style={{ color: 'rgba(0,0,0,0.6)' }}>
            ESTIMATED ORDER TOTAL
          </Text>
          <Text className="text-[38px] font-extrabold text-black mt-4">{formatPrice(vm.total)}</Text>
          <Text className="text-xs font-medium mt-2" style={{ color: 'rgba(0,0,0,0.6)' }}>
            {vm.itemCount} {vm.itemCount === 1 ? 'item' : 'items'} · FitPod Cafe
          </Text>
        </View>

        {/* Details */}
        <View className="mt-6 rounded-[22px] border border-[#292929] bg-[#111111] p-5">
          <Text className="mb-4 text-lg font-bold text-white">Order details</Text>

          {vm.lines.map((line) => (
            <View key={line.menuItemId} className="flex-row items-center justify-between py-1.5">
              <Text className="text-sm text-[#A0A0A0] flex-1 mr-3">
                {line.quantity} × {line.name}
              </Text>
              <Text className="text-sm font-semibold text-white">{formatPrice(line.unitPrice * line.quantity)}</Text>
            </View>
          ))}

          <View className="my-4 h-px bg-[#292929]" />

          <DetailRow label="Pickup" value={vm.pickupAt ? formatPickup(vm.pickupAt) : '-'} />
          <DetailRow label="Payment method" value={PAYMENT_METHOD_LABELS[vm.paymentMethod] ?? '-'} />
          {vm.note.trim() !== '' && <DetailRow label="Note" value={vm.note.trim()} />}

          <View className="my-4 h-px bg-[#292929]" />

          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-bold text-white">Estimated total</Text>
            <Text className="text-base font-extrabold" style={{ color: COLORS.GREEN }}>
              {formatPrice(vm.total)}
            </Text>
          </View>
        </View>

        {/* Problems and notices */}
        {vm.error !== '' && (
          <View className="mt-5">
            <Text className="text-sm" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
              {vm.error}
            </Text>
            <TouchableOpacity className="mt-3 h-11 rounded-lg border border-[#303030] items-center justify-center" onPress={navigation.goBack} accessibilityRole="button">
              <Text className="text-xs font-bold text-white">Back to cart</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Footer */}
      <View className="border-t border-[#222222] bg-black px-6 pb-3 pt-4">
        <TouchableOpacity
          className="flex-row items-center justify-center rounded-2xl py-4"
          style={{ backgroundColor: vm.canConfirm ? COLORS.GREEN : 'rgba(182,255,0,0.4)' }}
          onPress={handleConfirm}
          disabled={!vm.canConfirm}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={vm.isSubmitting ? 'Submitting order' : 'Confirm order'}
        >
          {vm.isSubmitting ? (
            <ActivityIndicator color={COLORS.BACKGROUND} />
          ) : (
            <Text className="text-base font-extrabold text-black">Confirm order</Text>
          )}
        </TouchableOpacity>
        <Text className="mt-3 text-center text-[11px] text-[#777777]">The server will confirm the total. No payment is taken here.</Text>
      </View>
    </SafeAreaView>
  );
};

export default CafeReviewPaymentScreen;
