import { paymentLabel } from '../../features/payments/paymentStatus';
import CafeCancellation from './CafeCancellation';
/**
 * CafeOrdersScreen.js  (View)
 * ------------------------------------------------------------------
 * "My orders": the customer's cafe orders, with the ones still being
 * prepared at the top and past orders below. Tapping an order opens
 * its tracking screen. It refreshes by itself while any order is still
 * in progress. Covers View Order History and View Order Details.
 * All logic is in useCafeOrdersViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { ActivityIndicator, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Text from '../components/AppText';
import ScreenHeader from '../components/CafeScreenHeader';
import CafeCartAvailability from '../components/CafeCartAvailability';
import useCafeOrdersViewModel from '../../viewmodels/useCafeOrdersViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';
import { PAYMENT_METHOD_LABELS, ORDER_STATUS_PILLS } from '../../models/cafeOrder';
import { formatPickup } from '../../models/cafeTime';

/** One order in the list. */
const OrderListCard = ({ order, onOpen }) => {
  const pill = ORDER_STATUS_PILLS[order.status];
  const itemsText = order.items.map((item) => `${item.quantity} × ${item.name}`).join(', ');

  return (
    <TouchableOpacity
      className="bg-[#171717] border border-[#303030] rounded-2xl p-4 mb-3"
      onPress={() => onOpen(order)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Order ${order.orderNumber}, ${pill.label}, ${formatPrice(order.total)}. Open`}
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-white text-sm font-bold">{order.orderNumber}</Text>
        <View className="rounded-full border px-3 py-1" style={{ borderColor: pill.color }}>
          <Text className="text-[10px] font-extrabold" style={{ color: pill.color }}>
            {pill.label.toUpperCase()}
          </Text>
        </View>
      </View>
      <Text className="text-[#A0A0A0] text-xs mt-3" numberOfLines={2}>
        {itemsText}
        {order.paymentStatus ? ' · ' + (PAYMENT_METHOD_LABELS[order.paymentMethod] || 'Payment') + ' · ' + paymentLabel(order.paymentStatus) : ''}
      </Text>
      <View className="flex-row items-center justify-between mt-3">
        <Text className="text-[#777777] text-[11px]">Pickup · {formatPickup(order.pickupAt)}</Text>
        <Text className="text-sm font-bold" style={{ color: COLORS.GREEN }}>
          {formatPrice(order.total)}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

const CafeOrdersScreen = ({ navigation }) => {
  const vm = useCafeOrdersViewModel();
  const openOrder = (order) => navigation.navigate('CafeOrderTracking', { orderId: order.id });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="My orders" onBack={navigation.goBack} />
      <CafeCartAvailability orders canDiscard={!vm.isLoading && !vm.loadError} />
      <TouchableOpacity onPress={() => navigation.navigate("WalletHistory",{kind:"cafe"})}><Text className="px-5 py-3 font-bold text-[#B6FF00]">Cafe payment history</Text></TouchableOpacity>

      {vm.isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator color={COLORS.GREEN} />
          <Text className="text-[#A0A0A0] text-xs mt-3">Loading your orders...</Text>
        </View>
      ) : vm.loadError ? (
        <View className="mx-5 bg-[#171717] border border-[#303030] rounded-2xl p-5">
          <Text className="text-sm" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
            {vm.loadError}
          </Text>
          <TouchableOpacity className="mt-4 h-11 rounded-lg bg-[#B6FF00] items-center justify-center" onPress={vm.reload} accessibilityRole="button">
            <Text className="text-black font-bold text-xs">Try again</Text>
          </TouchableOpacity>
        </View>
      ) : !vm.hasOrders ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text style={{ fontSize: 48 }}>🧾</Text>
          <Text className="text-white text-lg font-bold mt-3">No orders yet</Text>
          <Text className="text-[#A0A0A0] text-sm text-center mt-1">When you order from the cafe, it will show up here.</Text>
          <TouchableOpacity className="mt-6 px-6 h-12 rounded-xl bg-[#B6FF00] items-center justify-center" onPress={navigation.goBack} accessibilityRole="button">
            <Text className="text-black font-bold text-sm">Browse the menu</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
          {vm.active.length > 0 && (
            <View className="mb-4">
              <Text className="text-white text-base font-bold mb-3">In progress</Text>
              {vm.active.map((order) => (
                <View key={order.id}>
                  <OrderListCard order={order} onOpen={openOrder} />
                  <CafeCancellation order={order} reload={vm.reload} />
                </View>
              ))}
            </View>
          )}
          {vm.past.length > 0 && (
            <View>
              <Text className="text-white text-base font-bold mb-3">Past orders</Text>
              {vm.past.map((order) => (
                <View key={order.id}>
                  <OrderListCard order={order} onOpen={openOrder} />
                  <CafeCancellation order={order} reload={vm.reload} />
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

export default CafeOrdersScreen;
