/**
 * CafeItemDetailsScreen.js  (View)
 * ------------------------------------------------------------------
 * One drink in detail: picture, price, size, description, a quantity
 * control and the "Add to cart" button. It receives the drink from the
 * menu screen (route.params.item). Covers View Menu Item Details and
 * Specify Item Quantity.
 * ------------------------------------------------------------------
 */
import React from 'react';
import { ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Text from '../components/AppText';
import ItemImage from '../components/CafeItemImage';
import QuantityStepper from '../components/CafeQuantityStepper';
import ScreenHeader from '../components/CafeScreenHeader';
import useCafeItemDetailsViewModel from '../../viewmodels/useCafeItemDetailsViewModel';
import { COLORS, formatPrice } from '../../constants/cafeTheme';

/** The actual screen; it needs a drink, so the wrapper below checks for one first. */
const ItemDetails = ({ item, categoryName, navigation }) => {
  const vm = useCafeItemDetailsViewModel(item);

  const handleAdd = () => {
    if (vm.addToCart()) navigation.goBack();
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />
      <ScreenHeader title="Item details" onBack={navigation.goBack} />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        <View className="rounded-2xl overflow-hidden mb-5">
          <ItemImage item={item} height={200} emojiSize={80} />
        </View>

        <Text className="text-[10px] font-extrabold tracking-wider" style={{ color: COLORS.GREEN }}>
          {(categoryName ?? '').toUpperCase()}
        </Text>
        <Text className="text-white text-[26px] font-extrabold mt-1">{item.name}</Text>

        <View className="flex-row items-center justify-between mt-3">
          <Text className="text-lg font-bold" style={{ color: COLORS.GREEN }}>
            {formatPrice(item.price)}
          </Text>
          {item.sizeMl ? <Text className="text-[#A0A0A0] text-xs">{item.sizeMl} ml</Text> : null}
        </View>

        <Text className="text-[#A0A0A0] text-sm leading-6 mt-4">{item.description || 'No description.'}</Text>

        {!item.isAvailable ? (
          <Text className="text-sm font-semibold mt-6" style={{ color: COLORS.DANGER }}>
            This drink is currently unavailable.
          </Text>
        ) : (
          <View className="flex-row items-center justify-between mt-6 bg-[#171717] border border-[#303030] rounded-2xl p-4">
            <View>
              <Text className="text-white text-sm font-semibold">Quantity</Text>
              {vm.quantityAlreadyInCart > 0 && (
                <Text className="text-[#A0A0A0] text-[11px] mt-1">{vm.quantityAlreadyInCart} already in your cart</Text>
              )}
            </View>
            <QuantityStepper value={vm.quantity} max={vm.maxQuantity} label={item.name} onDecrease={vm.decrease} onIncrease={vm.increase} />
          </View>
        )}
      </ScrollView>

      <View className="px-5 pt-3 pb-2 border-t border-[#303030]">
        <TouchableOpacity
          className="h-14 rounded-xl flex-row items-center justify-center"
          style={{ backgroundColor: item.isAvailable ? COLORS.GREEN : '#555555' }}
          disabled={!item.isAvailable}
          onPress={handleAdd}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={item.isAvailable ? `Add ${vm.quantity} to cart, ${formatPrice(vm.lineTotal)}` : 'Unavailable'}
        >
          <Text className="text-black font-extrabold text-[15px]">
            {item.isAvailable ? `Add to cart · ${formatPrice(vm.lineTotal)}` : 'Unavailable'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const CafeItemDetailsScreen = ({ navigation, route }) => {
  const item = route?.params?.item;

  if (!item) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }}>
        <ScreenHeader title="Item details" onBack={navigation.goBack} />
        <Text className="text-[#A0A0A0] text-sm px-5 mt-4">This drink could not be found. Please go back and try again.</Text>
      </SafeAreaView>
    );
  }
  return <ItemDetails item={item} categoryName={route.params.categoryName} navigation={navigation} />;
};

export default CafeItemDetailsScreen;
