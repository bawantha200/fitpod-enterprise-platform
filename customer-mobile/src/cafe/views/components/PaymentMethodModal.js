/**
 * PaymentMethodModal.js  (View component)
 * A sheet that slides up with the three ways to pay: FitPod Wallet,
 * PayHere card, or cash at the counter. The wallet is switched off
 * when its balance is too low for the order.
 */
import React from 'react';
import { Modal, TouchableOpacity, View } from 'react-native';
import { X } from 'lucide-react-native';
import Text from './CafeText';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '../../models/cafeOrder';
import { COLORS, formatPrice } from '../../constants/cafeTheme';

const PaymentMethodModal = ({ visible, selected, walletBalance, walletIsEnough, onSelect, onClose }) => {
  const options = [
    {
      method: PAYMENT_METHODS.WALLET,
      disabled: !walletIsEnough,
      detail:
        walletBalance === null
          ? 'Checking your balance...'
          : walletIsEnough
            ? `Balance ${formatPrice(walletBalance)}`
            : `Balance ${formatPrice(walletBalance)} is too low for this order`,
    },
    { method: PAYMENT_METHODS.ONLINE, disabled: false, detail: 'Pay now by card with PayHere' },
    { method: PAYMENT_METHODS.CASH, disabled: false, detail: 'Pay when you collect your order' },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.7)' }}>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close payment options" />
        <View className="bg-[#171717] rounded-t-3xl border-t border-[#303030] px-5 pt-5 pb-8">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-white text-lg font-bold" accessibilityRole="header">
              How would you like to pay?
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
              <X size={22} color={COLORS.MUTED} />
            </TouchableOpacity>
          </View>

          {options.map((option) => {
            const isSelected = option.method === selected;
            return (
              <TouchableOpacity
                key={option.method}
                className={`flex-row items-center rounded-xl border p-4 mb-3 ${isSelected ? 'border-[#B6FF00] bg-[#222222]' : 'border-[#303030] bg-[#171717]'}`}
                style={{ opacity: option.disabled ? 0.45 : 1 }}
                disabled={option.disabled}
                onPress={() => onSelect(option.method)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected, disabled: option.disabled }}
                accessibilityLabel={PAYMENT_METHOD_LABELS[option.method]}
              >
                <View className={`w-5 h-5 rounded-full border-2 items-center justify-center ${isSelected ? 'border-[#B6FF00]' : 'border-[#777777]'}`}>
                  {isSelected && <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00]" />}
                </View>
                <View className="ml-3 flex-1">
                  <Text className="text-white text-sm font-semibold">{PAYMENT_METHOD_LABELS[option.method]}</Text>
                  <Text className="text-[#A0A0A0] text-xs mt-0.5">{option.detail}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </Modal>
  );
};

export default PaymentMethodModal;
