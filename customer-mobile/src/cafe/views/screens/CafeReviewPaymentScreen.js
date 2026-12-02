/**
 * CafeReviewPaymentScreen.js  (View)
 * ------------------------------------------------------------------
 * "Review & pay": the last look before an order is paid for and placed.
 * What the button does depends on how the customer chose to pay:
 *   - FitPod Wallet        -> pays from the wallet balance
 *   - PayHere card         -> pays online (a clearly marked demo for now)
 *   - Cash at the counter  -> places the order, nothing is paid now
 * The order is created only when the payment worked. Styled like the
 * wallet "Review payment" screen. All logic is in
 * useCafeReviewPaymentViewModel - this file only draws.
 * Covers Pay With Wallet, Pay Online, Pay At Counter and Confirm Order.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, Lock } from 'lucide-react-native';

import Text from '../components/CafeText';
import ScreenHeader from '../components/ScreenHeader';
import useCafeReviewPaymentViewModel from '../../viewmodels/useCafeReviewPaymentViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { DEV_PAYMENT_SIMULATION } from '../../constants/cafeConfig';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '../../models/cafeOrder';
import { formatPickup } from '../../models/cafeTime';
import { PAYMENT_OUTCOMES } from '../../services/cafePaymentService';

const OUTCOME_LABELS = [
  [PAYMENT_OUTCOMES.SUCCESS, 'Success'],
  [PAYMENT_OUTCOMES.DECLINED, 'Declined'],
  [PAYMENT_OUTCOMES.CANCELLED, 'Cancelled'],
];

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

  const handlePay = async () => {
    const order = await vm.pay();
    if (order) navigation.replace('CafeOrderSuccess', { order });
  };

  const isCash = vm.paymentMethod === PAYMENT_METHODS.CASH;
  const isWallet = vm.paymentMethod === PAYMENT_METHODS.WALLET;
  const isOnline = vm.paymentMethod === PAYMENT_METHODS.ONLINE;
  const walletTooLow = isWallet && vm.walletBalance !== null && !vm.walletIsEnough;

  const buttonLabel = isWallet
    ? `Pay ${formatPrice(vm.total)} from wallet`
    : isOnline
      ? `Pay ${formatPrice(vm.total)} with PayHere`
      : 'Confirm order';

  const caption = isWallet
    ? 'Paid from your FitPod wallet.'
    : isOnline
      ? DEV_PAYMENT_SIMULATION
        ? 'Demo checkout · No money will be charged.'
        : 'Secure checkout · Processed by PayHere'
      : 'No payment now. You pay at the counter when you collect your order.';

  // Opened without the details it needs (should not happen): explain and go back.
  if (!route?.params || vm.lines.length === 0) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }}>
        <ScreenHeader title="Review & pay" onBack={navigation.goBack} />
        <Text className="text-[#A0A0A0] text-sm px-5 mt-4">There is nothing to pay for. Please go back to your cart.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="Review & pay" onBack={navigation.goBack} />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <Text className="text-sm text-[#A0A0A0] mt-1 mb-6">One last look before you {isCash ? 'confirm' : 'pay'}.</Text>

        {/* Amount */}
        <View className="rounded-[24px] bg-[#B6FF00] p-6">
          <Text className="text-xs font-extrabold tracking-[2px]" style={{ color: 'rgba(0,0,0,0.6)' }}>
            {isCash ? 'TO PAY AT THE COUNTER' : 'PAYING FOR YOUR CAFE ORDER'}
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
          {isWallet && vm.walletBalance !== null && (
            <>
              <DetailRow label="Wallet balance" value={formatPrice(vm.walletBalance)} />
              {vm.walletIsEnough && <DetailRow label="Balance after payment" value={formatPrice(vm.walletBalance - vm.total)} />}
            </>
          )}
          {vm.bookingId && <DetailRow label="Pod booking" value={vm.booking ? `${vm.booking.id} · ${vm.booking.label}` : vm.bookingId} />}
          {vm.note.trim() !== '' && <DetailRow label="Note" value={vm.note.trim()} />}

          <View className="my-4 h-px bg-[#292929]" />

          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-bold text-white">{isCash ? 'Total to pay at the counter' : 'Total to pay'}</Text>
            <Text className="text-base font-extrabold" style={{ color: COLORS.GREEN }}>
              {formatPrice(vm.total)}
            </Text>
          </View>
        </View>

        {/* Problems and notices */}
        {walletTooLow && (
          <View className="mt-5">
            <Text className="text-sm" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
              Your wallet balance ({formatPrice(vm.walletBalance)}) is too low for this order.
            </Text>
            <TouchableOpacity className="mt-3 h-11 rounded-lg border border-[#B6FF00] items-center justify-center" onPress={navigation.goBack} accessibilityRole="button">
              <Text className="text-xs font-bold" style={{ color: COLORS.GREEN }}>
                Choose another way to pay
              </Text>
            </TouchableOpacity>
          </View>
        )}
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
        {vm.notice !== '' && (
          <Text className="text-sm mt-5 text-[#FFDE59]" accessibilityRole="alert">
            {vm.notice}
          </Text>
        )}

        {/* DEVELOPMENT ONLY: choose what the pretend card payment does */}
        {DEV_PAYMENT_SIMULATION && isOnline && (
          <View className="mt-6 rounded-xl border border-dashed border-[#303030] p-3">
            <Text className="text-[11px] text-[#777777] mb-2">Demo result of the card payment (development only)</Text>
            <View className="flex-row" style={{ gap: 8 }}>
              {OUTCOME_LABELS.map(([outcome, label]) => {
                const selected = vm.simulatedOutcome === outcome;
                return (
                  <TouchableOpacity
                    key={outcome}
                    className={`flex-1 py-2 rounded-lg items-center border ${selected ? 'bg-[#B6FF00] border-[#B6FF00]' : 'bg-[#222222] border-[#303030]'}`}
                    onPress={() => vm.chooseSimulatedOutcome(outcome)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Demo result: ${label}`}
                  >
                    <Text className={`text-xs font-semibold ${selected ? 'text-black' : 'text-white'}`}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Footer */}
      <View className="border-t border-[#222222] bg-black px-6 pb-3 pt-4">
        <TouchableOpacity
          className="flex-row items-center justify-center rounded-2xl py-4"
          style={{ backgroundColor: vm.canPay ? COLORS.GREEN : 'rgba(182,255,0,0.4)' }}
          onPress={handlePay}
          disabled={!vm.canPay}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={vm.isPaying ? 'Processing payment' : buttonLabel}
        >
          {vm.isPaying ? (
            <ActivityIndicator color={COLORS.BACKGROUND} />
          ) : (
            <>
              <Text className="mr-2 text-base font-extrabold text-black">{buttonLabel}</Text>
              {isCash ? <Check size={18} color={COLORS.BACKGROUND} strokeWidth={2.4} /> : <Lock size={18} color={COLORS.BACKGROUND} strokeWidth={2} />}
            </>
          )}
        </TouchableOpacity>
        <Text className="mt-3 text-center text-[11px] text-[#777777]">{caption}</Text>
      </View>
    </SafeAreaView>
  );
};

export default CafeReviewPaymentScreen;
