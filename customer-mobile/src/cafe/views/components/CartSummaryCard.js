/**
 * CartSummaryCard.js  (View component)
 * The card above the tab bar on the menu: "3 items in your cart",
 * the total, and the lime "View Cart" button (as in Figma). The screen
 * only shows it when the cart is not empty.
 */
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { ShoppingBag } from 'lucide-react-native';
import Text from './CafeText';
import { COLORS, formatPrice } from '../../constants/cafeTheme';

const CartSummaryCard = ({ itemCount, total, onPress }) => (
  <View className="mx-5 mb-3 rounded-2xl bg-[#171717] border border-[#303030] p-4">
    <View className="flex-row items-center justify-between">
      <Text className="text-white text-[13px]">
        {itemCount} {itemCount === 1 ? 'item' : 'items'} in your cart
      </Text>
      <Text className="text-xl font-extrabold" style={{ color: COLORS.GREEN }}>
        {formatPrice(total)}
      </Text>
    </View>
    <TouchableOpacity
      className="mt-3 h-14 rounded-xl bg-[#B6FF00] flex-row items-center justify-center"
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`View cart, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}, ${formatPrice(total)}`}
    >
      <Text className="text-black font-extrabold text-[15px]">View Cart</Text>
      <View className="ml-2">
        <ShoppingBag size={20} color={COLORS.BACKGROUND} strokeWidth={2.2} />
      </View>
    </TouchableOpacity>
  </View>
);

export default CartSummaryCard;
