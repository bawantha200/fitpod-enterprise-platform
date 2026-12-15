/**
 * CafeItemCard.js  (View component)
 * One drink or bowl on the menu, as in Figma: picture, name, short
 * description and size, price, and a "- 0 +" control right on the card.
 * Tapping the picture or name opens the details. Unavailable items are
 * dimmed and cannot be added.
 */
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import ItemImage from './CafeItemImage';
import QuantityStepper from './CafeQuantityStepper';
import { MAX_QUANTITY_PER_ITEM } from '../../models/cafeCart';
import { COLORS, formatPrice } from '../../constants/cafeTheme';

const CafeItemCard = ({ item, quantityInCart, onOpen, onChangeQuantity }) => (
  <View className="bg-[#171717] border border-[#303030] rounded-2xl overflow-hidden" style={{ opacity: item.isAvailable ? 1 : 0.6 }}>
    <TouchableOpacity
      onPress={() => onOpen(item)}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${formatPrice(item.price)}${item.isAvailable ? '' : ', unavailable'}. Open details`}
    >
      <ItemImage item={item} height={112} />
      <View className="px-3 pt-3">
        <Text className="text-white text-sm font-bold" numberOfLines={1}>
          {item.name}
        </Text>
        <Text className="text-[#A0A0A0] text-[11px] mt-1" numberOfLines={1}>
          {item.description}{item.sizeMl ? ` · ${item.sizeMl} ml` : ''}
        </Text>
        <Text className="text-sm font-bold mt-2" style={{ color: COLORS.GREEN }}>
          {formatPrice(item.price)}
        </Text>
      </View>
    </TouchableOpacity>

    <View className="px-3 pb-2 pt-1">
      {item.isAvailable ? (
        <QuantityStepper
          wide
          min={0}
          value={quantityInCart}
          max={MAX_QUANTITY_PER_ITEM}
          label={item.name}
          onDecrease={() => onChangeQuantity(item, -1)}
          onIncrease={() => onChangeQuantity(item, 1)}
        />
      ) : (
        <Text className="text-xs font-semibold text-center py-3" style={{ color: COLORS.DANGER }}>
          Unavailable
        </Text>
      )}
    </View>
  </View>
);

export default CafeItemCard;
