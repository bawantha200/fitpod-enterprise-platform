/**
 * CafeReviewPaymentScreen.js  (View)
 * ------------------------------------------------------------------
 * Reviews and confirms a Module 04 order. Payment-method selection is
 * passed as context; payment is handled separately.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { TextInput, ActivityIndicator, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Text from '../components/AppText';
import ScreenHeader from '../components/CafeScreenHeader';
import CafeCartAvailability from '../components/CafeCartAvailability';
import useCafeReviewPaymentViewModel from '../../viewmodels/useCafeReviewPaymentViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import CafePaymentCards from '../components/CafePaymentCards';
import useWalletViewModel from '../../viewmodels/useWalletViewModel';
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
  const funds = useWalletViewModel(navigation, true);
  const vm = useCafeReviewPaymentViewModel(route?.params, funds);

  const handleConfirm = async () => {
    const order = await vm.confirmOrder();
    if (order) navigation.replace('CafeOrderSuccess', { orderId: order.id });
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

      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <Text className="text-sm text-[#A0A0A0] mt-1 mb-6">Check your pickup and final price before paying.</Text>

        {/* Amount */}
        <View className="rounded-[24px] bg-[#B6FF00] p-6">
          <Text className="text-xs font-extrabold tracking-[2px]" style={{ color: 'rgba(0,0,0,0.6)' }}>
            {vm.quoted ? 'ORDER TOTAL' : 'ESTIMATED ORDER TOTAL'}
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
          {!vm.quoted && <TextInput accessibilityLabel="Promotion code" placeholder="Promotion code (optional)"
            placeholderTextColor="#aaa" className="text-white p-3 border border-[#333] rounded-xl"
            value={vm.promoCode} maxLength={80} editable={!vm.isSubmitting} onChangeText={vm.setPromoCode} />}
          <DetailRow label="Subtotal" value={formatPrice(vm.subtotal)} />
          {vm.quoted && <DetailRow label="Discount" value={formatPrice(vm.discount)} />}
          <DetailRow label="Payment method" value={PAYMENT_METHOD_LABELS[vm.paymentMethod] ?? '-'} />
          {vm.note.trim() !== '' && <DetailRow label="Note" value={vm.note.trim()} />}

          <View className="my-4 h-px bg-[#292929]" />

          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-bold text-white">{vm.quoted ? 'Total' : 'Estimated total'}</Text>
            <Text className="text-base font-extrabold" style={{ color: COLORS.GREEN }}>
              {formatPrice(vm.total)}
            </Text>
          </View>
        </View>

        <CafePaymentCards funds={funds} total={vm.total} quoted={vm.quoted}
          selected={vm.changingTo || vm.paymentMethod} locked={vm.locked} onSelect={vm.selectMethod} />
        {vm.changingTo && <View className="rounded-xl border border-[#555] p-4">
          <Text className="text-white">Switching to {PAYMENT_METHOD_LABELS[vm.changingTo]} will cancel the unpaid order. Review the new price before paying.</Text>
          <TouchableOpacity disabled={vm.isSubmitting} onPress={() => vm.confirmOrder('cancel')}>
            <Text className="py-4 font-bold text-[#b6ff00]">Cancel unpaid order and switch</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={vm.isSubmitting} onPress={vm.keepMethod}>
            <Text className="py-2 text-white">Keep current method</Text>
          </TouchableOpacity>
        </View>}
        {vm.needsPhone && (
          <View className="mt-4">
            <Text className="text-sm font-bold text-white">PayHere contact number</Text>
            <TextInput autoFocus accessibilityLabel="PayHere contact number" keyboardType="phone-pad"
              value={vm.contactPhone} onChangeText={vm.setContactPhone} editable={!vm.isSubmitting}
              maxLength={24} className="mt-2 rounded-xl border border-[#666666] p-3 text-white" />
            <Text className="mt-1 text-xs text-[#BBBBBB]">For this checkout only. Your profile will not change.</Text>
          </View>
        )}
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

      {vm.canCancel && <TouchableOpacity onPress={() => vm.confirmOrder('cancel')} accessibilityRole="button">
        <Text className="text-center p-3 text-white">Cancel checkout</Text>
      </TouchableOpacity>}
      <View className="border-t border-[#222222] bg-black px-6 pb-3 pt-4">
        <TouchableOpacity
          className="flex-row items-center justify-center rounded-2xl py-4"
          style={{ backgroundColor: vm.canConfirm ? COLORS.GREEN : 'rgba(182,255,0,0.4)' }}
          onPress={handleConfirm}
          disabled={!vm.canConfirm}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={vm.isSubmitting ? 'Submitting order' : vm.label}
        >
          {vm.isSubmitting ? (
            <ActivityIndicator color={COLORS.BACKGROUND} />
          ) : (
            <Text className="text-base font-extrabold text-black">{vm.label}</Text>
          )}
        </TouchableOpacity>
        <Text className="mt-3 text-center text-[11px] text-[#777777]">{vm.quoted ? 'Confirm only if you agree to the final amount.' : 'Reviewing the price does not charge you.'}</Text>
      </View>
    </SafeAreaView>
  );
};

export default function CafeReviewPaymentRoute(props) {
  return <CafeCartAvailability navigation={props.navigation}><CafeReviewPaymentScreen {...props} /></CafeCartAvailability>;
}
