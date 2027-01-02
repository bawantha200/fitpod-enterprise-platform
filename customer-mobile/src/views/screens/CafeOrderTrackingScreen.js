import { paymentLabel } from '../../features/payments/paymentStatus';
import CafeCancellation from './CafeCancellation';
/**
 * CafeOrderTrackingScreen.js  (View)
 * ------------------------------------------------------------------
 * "Order status" (Figma: "Cafe order tracking"): the order number, a
 * friendly headline, the Received / Preparing / Ready tracker, the
 * pickup time and the list of what was ordered. It refreshes by itself
 * while the cafe is working on the order.
 * Covers Track Order Status and View Order Details.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Clock } from 'lucide-react-native';

import Text from '../components/AppText';
import ItemImage from '../components/CafeItemImage';
import OrderStatusTracker from '../components/CafeOrderStatusTracker';
import ScreenHeader from '../components/CafeScreenHeader';
import useCafeOrderTrackingViewModel from '../../viewmodels/useCafeOrderTrackingViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { PAYMENT_METHOD_LABELS, ORDER_STATUS, getPaymentBadge, getPickupCard, getStatusCopy, getTotalLabel, getTrackerSteps } from '../../models/cafeOrder';

const CafeOrderTrackingScreen = ({ navigation, route }) => {
  const orderId = route?.params?.orderId;
  const vm = useCafeOrderTrackingViewModel(orderId);
  const { order } = vm;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="Order status" onBack={navigation.goBack} />

      {vm.isLoading && (
        <View className="items-center mt-10">
          <ActivityIndicator color={COLORS.GREEN} />
          <Text className="text-[#A0A0A0] text-xs mt-3">Loading your order...</Text>
        </View>
      )}

      {!vm.isLoading && !order && (
        <View className="px-5 mt-4">
          <Text className="text-sm" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
            {vm.loadError || 'This order could not be found.'}
          </Text>
          {vm.loadError !== '' && <TouchableOpacity className="mt-4 h-11 rounded-lg border border-[#303030] items-center justify-center" onPress={vm.reload} accessibilityRole="button"><Text className="text-white text-sm font-bold">Try again</Text></TouchableOpacity>}
        </View>
      )}

      {order && (() => {
        const unpaid = order.status === 'pending' && order.paymentStatus !== 'PAID';
        const copy = unpaid ? {headline:'Awaiting payment', subtitle:'Preparation starts only after payment is verified.'} : getStatusCopy(order);
        const steps = getTrackerSteps(order);
        const badge = getPaymentBadge(order, formatPrice);
        const pickup = getPickupCard(order);
        const photoItems = order.items.slice(0, 2);
        const showPickup = !unpaid && order.status !== ORDER_STATUS.REJECTED && order.status !== ORDER_STATUS.CANCELLED && order.status !== ORDER_STATUS.COMPLETED;

        return (
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
            <Text className="text-[10px] font-extrabold tracking-wider mt-2" style={{ color: COLORS.GREEN }}>
              ORDER {order.orderNumber}
            </Text>
            <Text className="text-white text-[28px] font-extrabold mt-2" style={{ lineHeight: 34 }} accessibilityRole="header">
              {copy.headline}
            </Text>
            <Text className="text-[#A0A0A0] text-sm mt-2 mb-5">{copy.subtitle}</Text>

            <CafeCancellation order={order} reload={vm.reload} />
            {order.paymentStatus && <View className="mb-4 p-4 rounded-xl bg-[#171717]">
              <Text className="text-white font-bold">{order.paidAt && ['PAID','REFUNDED'].includes(order.paymentStatus) ? 'Payment receipt' : 'Payment'} · {paymentLabel(order.paymentStatus)}</Text>
              <Text className="text-white">{PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Payment'} · {formatPrice(order.total)}</Text>
              <Text className="text-white">{order.paymentReference}</Text>
              {order.paidAt && <Text className="text-white">Paid {new Date(order.paidAt).toLocaleString('en-GB', {timeZone:'Asia/Colombo'})}</Text>}
              {order.refundedAt && <Text className="text-white">Refunded to Wallet {new Date(order.refundedAt).toLocaleString('en-GB', {timeZone:'Asia/Colombo'})}</Text>}
              <Text className="mt-2 text-white">Subtotal {Number.isFinite(order.subtotal) ? formatPrice(order.subtotal) : 'unavailable'}</Text>
              <Text className="mt-2 text-white">Discount {Number.isFinite(order.discount) ? formatPrice(order.discount) : 'unavailable'}</Text>
              <Text className="mt-2 text-white">Pickup {order.pickupAt ? new Date(order.pickupAt).toLocaleString('en-GB',{timeZone:'Asia/Colombo'}) : 'unavailable'}</Text>
              <TouchableOpacity onPress={vm.reload}><Text className="mt-3 text-white underline">Check payment status</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => navigation.navigate("WalletHistory", {kind:"cafe",reference:order.id})}><Text className="mt-3 font-bold text-[#B6FF00]">Payment attempts and refund details</Text></TouchableOpacity>
            </View>}
            <View className="flex-row mb-5" style={{ gap: 12 }}>
              {photoItems.map((item) => (
                <View key={item.menuItemId} className="flex-1 rounded-2xl overflow-hidden">
                  <ItemImage item={item} height={140} emojiSize={48} />
                </View>
              ))}
            </View>

            {/* Status */}
            <View className="bg-[#171717] border border-[#303030] rounded-2xl p-5">
              <View className="flex-row items-center justify-between">
                <Text className="text-white text-xl font-bold">{copy.title}</Text>
                {badge && (
                  <View className="border border-[#B6FF00] rounded-full px-3 py-1">
                    <Text className="text-[10px] font-extrabold" style={{ color: COLORS.GREEN }}>
                      {badge}
                    </Text>
                  </View>
                )}
              </View>
              {unpaid ? <Text className="text-white">Check payment status before retrying.</Text> : steps ? (
                <OrderStatusTracker steps={steps} />
              ) : (
                <Text className="text-[#A0A0A0] text-sm mt-3">
                  {order.status === ORDER_STATUS.REJECTED
                    ? 'The cafe could not accept this order. Contact support with your order reference if you have a payment question.'
                    : 'This order was cancelled. Contact support with your order reference if you have a payment question.'}
                </Text>
              )}
            </View>

            {/* Pickup */}
            {showPickup && (
              <View className="flex-row border border-[#B6FF00] rounded-2xl p-4 mt-4">
                <Clock size={22} color={COLORS.GREEN} strokeWidth={2} />
                <View className="flex-1 ml-3">
                  <Text className="text-sm font-bold" style={{ color: COLORS.GREEN }}>
                    {pickup.title}
                  </Text>
                  <Text className="text-[#A0A0A0] text-xs mt-1 leading-5">{pickup.detail}</Text>
                </View>
              </View>
            )}

            {/* What was ordered */}
            <View className="bg-[#171717] border border-[#303030] rounded-2xl p-5 mt-4">
              <Text className="text-white text-lg font-bold mb-3">Your order</Text>
              {order.items.map((item) => (
                <View key={item.menuItemId} className="flex-row items-center justify-between py-1.5">
                  <Text className="text-[#A0A0A0] text-[13px] flex-1 mr-3">
                    {item.quantity} × {item.name} · {formatPrice(item.unitPrice)}
                  </Text>
                  <Text className="text-white text-sm font-bold">{formatPrice(item.unitPrice * item.quantity)}</Text>
                </View>
              ))}
              {order.note !== '' && <Text className="text-[#A0A0A0] text-xs mt-2">Your note: {order.note}</Text>}
              <View className="border-t border-[#303030] mt-3 pt-3 flex-row items-center justify-between">
                <Text className="text-[#A0A0A0] text-sm">{getTotalLabel(order)}</Text>
                <Text className="text-base font-bold" style={{ color: COLORS.GREEN }}>
                  {formatPrice(order.total)}
                </Text>
              </View>
            </View>

          </ScrollView>
        );
      })()}
    </SafeAreaView>
  );
};

export default CafeOrderTrackingScreen;
