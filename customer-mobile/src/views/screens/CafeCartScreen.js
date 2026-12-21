/**
 * CafeCartScreen.js  (View)
 * ------------------------------------------------------------------
 * "Your cart" and checkout in one screen (Figma: "Cafe cart and order
 * summary"): change quantities, optionally use a pod booking start time
 * for pickup, choose a pickup time and payment-method context, then confirm
 * the order. Payment is handled separately.
 * Covers Update Order Items, Calculate Order Total, Select Pickup Time,
 * Select Payment Method (the payment itself is on the next screen).
 * All logic is in useCafeCheckoutViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import React, { useState } from 'react';
import { ScrollView, StatusBar, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, Check, ChevronRight } from 'lucide-react-native';

import Text from '../components/AppText';
import ItemImage from '../components/CafeItemImage';
import PaymentMethodModal from '../components/CafePaymentMethodModal';
import PickupPickerModal from '../components/CafePickupPickerModal';
import QuantityStepper from '../components/CafeQuantityStepper';
import ScreenHeader from '../components/CafeScreenHeader';
import useCafeCheckoutViewModel from '../../viewmodels/useCafeCheckoutViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { MAX_QUANTITY_PER_ITEM } from '../../models/cafeCart';
import { MAX_NOTE_LENGTH, PAYMENT_METHOD_LABELS } from '../../models/cafeOrder';
import { formatPickup } from '../../models/cafeTime';

const CafeCartScreen = ({ navigation }) => {
  const vm = useCafeCheckoutViewModel();
  const { cart } = vm;
  const [pickupOpen, setPickupOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  // Checks the choices, then opens the Review & Pay screen (the order is placed THERE, after paying).
  const handleReview = () => {
    const params = vm.prepareReview();
    if (params) navigation.navigate('CafeReviewPayment', params);
  };

  const openPickup = () => {
    vm.refreshSlots();
    setPickupOpen(true);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="Your cart" onBack={navigation.goBack} />

      {cart.lines.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text style={{ fontSize: 48 }}>🛒</Text>
          <Text className="text-white text-lg font-bold mt-3">Your cart is empty</Text>
          <Text className="text-[#A0A0A0] text-sm text-center mt-1">Add a fresh drink or bowl from the menu to get started.</Text>
          <TouchableOpacity className="mt-6 px-6 h-12 rounded-xl bg-[#B6FF00] items-center justify-center" onPress={navigation.goBack} accessibilityRole="button">
            <Text className="text-black font-bold text-sm">Browse the menu</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text className="text-white text-[28px] font-extrabold mt-2" accessibilityRole="header">
            A little refuel.
          </Text>
          <Text className="text-[#A0A0A0] text-sm mt-2 mb-5">
            {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'} · Freshly prepared at FitPod Cafe
          </Text>

          {/* The drinks */}
          <View className="bg-[#171717] border border-[#303030] rounded-2xl px-4">
            {cart.lines.map((line, index) => (
              <View key={line.menuItemId} className={`flex-row py-4 ${index > 0 ? 'border-t border-[#303030]' : ''}`}>
                <View className="rounded-lg overflow-hidden">
                  <ItemImage item={line} width={72} height={88} emojiSize={30} />
                </View>
                <View className="flex-1 ml-4 justify-between">
                  <View>
                    <Text className="text-white text-[15px] font-bold">{line.name}</Text>
                    <Text className="text-[#A0A0A0] text-[11px] mt-1">{formatPrice(line.unitPrice)} each</Text>
                  </View>
                  <View className="flex-row items-center justify-between">
                    <View className="-ml-2">
                      <QuantityStepper
                        min={0}
                        value={line.quantity}
                        max={MAX_QUANTITY_PER_ITEM}
                        label={line.name}
                        onDecrease={() => cart.changeQuantity(line.menuItemId, -1)}
                        onIncrease={() => cart.changeQuantity(line.menuItemId, 1)}
                      />
                    </View>
                    <Text className="text-white text-sm font-bold">{formatPrice(line.unitPrice * line.quantity)}</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>

          {/* Pre-order for the pod booking */}
          {vm.booking && (
            <TouchableOpacity
              className="flex-row bg-[#171717] border border-[#303030] rounded-2xl p-4 mt-4"
              onPress={() => vm.setUsePreorder(!vm.usePreorder)}
              activeOpacity={0.85}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: vm.usePreorder }}
              accessibilityLabel="Use my pod booking start time for pickup"
            >
              <View className={`w-6 h-6 rounded-md border-2 items-center justify-center ${vm.usePreorder ? 'bg-[#B6FF00] border-[#B6FF00]' : 'border-[#A0A0A0]'}`}>
                {vm.usePreorder && <Check size={16} color={COLORS.BACKGROUND} strokeWidth={3} />}
              </View>
              <View className="flex-1 ml-3">
                <Text className="text-white text-sm font-semibold">Use my pod booking time for pickup</Text>
                <Text className="text-[#A0A0A0] text-[11px] mt-1">
                  {vm.usePreorder ? 'Selected · Pickup at your session start' : 'Optional · Not selected'}
                </Text>
                <Text className="text-[#777777] text-[11px] mt-3">
                  Uses the booking start as pickup time. The booking is not linked to this order.
                </Text>
              </View>
            </TouchableOpacity>
          )}

          {/* Pickup, payment and total */}
          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4 mt-4">
            <TouchableOpacity
              className="flex-row items-center justify-between py-2"
              onPress={openPickup}
              disabled={vm.usePreorder}
              accessibilityRole="button"
              accessibilityLabel={`Pickup time, ${vm.pickupAt ? formatPickup(vm.pickupAt, vm.now) : 'none available'}. Change`}
            >
              <Text className="text-[#A0A0A0] text-sm">Pickup</Text>
              <View className="flex-row items-center">
                <Text className="text-sm font-semibold" style={{ color: vm.pickupAt ? COLORS.WHITE : COLORS.DANGER }}>
                  {vm.pickupAt ? formatPickup(vm.pickupAt, vm.now) : 'Cafe is closed'}
                </Text>
                {!vm.usePreorder && (
                  <View className="ml-1">
                    <ChevronRight size={16} color={COLORS.MUTED} />
                  </View>
                )}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-row items-center justify-between py-2"
              onPress={() => setPaymentOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Payment, ${PAYMENT_METHOD_LABELS[vm.paymentMethod]}. Change`}
            >
              <Text className="text-[#A0A0A0] text-sm">Payment</Text>
              <View className="flex-row items-center">
                <Text className="text-white text-sm font-semibold">{PAYMENT_METHOD_LABELS[vm.paymentMethod]}</Text>
                <View className="ml-1">
                  <ChevronRight size={16} color={COLORS.MUTED} />
                </View>
              </View>
            </TouchableOpacity>

            <View className="border-t border-[#303030] mt-2 pt-4 flex-row items-center justify-between">
              <Text className="text-white text-sm font-bold">Total</Text>
              <Text className="text-[32px] font-extrabold" style={{ color: COLORS.GREEN }}>
                {formatPrice(cart.total)}
              </Text>
            </View>
          </View>

          {/* Note for the kitchen */}
          <View className="mt-4">
            <TextInput
              className="bg-[#222222] border border-[#303030] rounded-xl px-4 py-3"
              style={{ color: COLORS.WHITE, fontSize: 14, minHeight: 48 }}
              value={vm.note}
              onChangeText={vm.setNote}
              placeholder="Add a note for the kitchen (optional)"
              placeholderTextColor={COLORS.MUTED}
              maxLength={MAX_NOTE_LENGTH}
              multiline
              accessibilityLabel="Note for the kitchen"
            />
          </View>

          {vm.error !== '' && (
            <Text className="text-sm mt-4" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
              {vm.error}
            </Text>
          )}

          <TouchableOpacity
            className="mt-5 h-14 rounded-xl flex-row items-center justify-center"
            style={{ backgroundColor: vm.canContinue ? COLORS.GREEN : '#555555' }}
            disabled={!vm.canContinue}
            onPress={handleReview}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Review and pay"
          >
            <Text className="text-black font-extrabold text-[15px]">Review & Pay</Text>
            <View className="ml-2">
              <ArrowRight size={20} color={COLORS.BACKGROUND} strokeWidth={2.4} />
            </View>
          </TouchableOpacity>
        </ScrollView>
      )}

      <PickupPickerModal
        visible={pickupOpen}
        slots={vm.slots}
        selectedIso={vm.pickupAt}
        onSelect={(iso) => {
          vm.choosePickup(iso);
          setPickupOpen(false);
        }}
        onClose={() => setPickupOpen(false)}
      />
      <PaymentMethodModal
        visible={paymentOpen}
        selected={vm.paymentMethod}
        walletBalance={vm.walletBalance}
        walletIsEnough={vm.walletIsEnough}
        onSelect={(method) => {
          vm.setPaymentMethod(method);
          setPaymentOpen(false);
        }}
        onClose={() => setPaymentOpen(false)}
      />
    </SafeAreaView>
  );
};

export default CafeCartScreen;
