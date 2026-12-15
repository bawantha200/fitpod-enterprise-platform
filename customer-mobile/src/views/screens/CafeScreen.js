/**
 * CafeScreen.js  (View)
 * ------------------------------------------------------------------
 * The "Cafe" tab (Figma: "Cafe menu"): browse the menu, search, filter
 * by category, and add drinks right from the cards. Covers the use
 * cases Browse Cafe Menu, Search Menu Items, View Menu Item Details
 * and Select Menu Items.
 * All logic is in useCafeMenuViewModel and useCafeCart - this file only
 * draws the screen.
 * ------------------------------------------------------------------
 */
import React, { useState } from 'react';
import { ActivityIndicator, FlatList, StatusBar, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Receipt, Search, Wallet, X } from 'lucide-react-native';

import Text from '../components/AppText';
import CafeItemCard from '../components/CafeItemCard';
import CartSummaryCard from '../components/CafeCartSummaryCard';
import CategoryTabs from '../components/CafeCategoryTabs';
import useCafeCart from '../../viewmodels/useCafeCart';
import useCafeMenuViewModel from '../../viewmodels/useCafeMenuViewModel';
import { COLORS } from '../../constants/cafeTheme';
import { MOCK_CUSTOMER } from '../../constants/cafeConfig';

const CafeScreen = ({ navigation }) => {
  const menu = useCafeMenuViewModel();
  const cart = useCafeCart();
  const [isSearching, setIsSearching] = useState(false);

  const openDetails = (item) =>
    navigation.navigate('CafeItemDetails', { item, categoryName: menu.categoryNames[item.categoryId] });
  const openCart = () => navigation.navigate('CafeCart');

  const toggleSearch = () => {
    if (isSearching) menu.setSearchText('');
    setIsSearching(!isSearching);
  };

  // The part above the cards. It is an element (not a function) so the search box keeps focus while typing.
  const header = (
    <View>
      <View className="flex-row items-center justify-between pt-4 pb-5">
        <View className="flex-row items-center">
          <Text className="text-white text-[27px] font-extrabold tracking-tight">FitPod</Text>
          <View className="w-[7px] h-[7px] rounded-full bg-[#B6FF00] ml-1 mt-3" />
        </View>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <TouchableOpacity
            className="w-10 h-10 items-center justify-center"
            onPress={toggleSearch}
            accessibilityRole="button"
            accessibilityLabel={isSearching ? 'Close search' : 'Search the menu'}
          >
            {isSearching ? <X size={22} color={COLORS.WHITE} strokeWidth={1.8} /> : <Search size={22} color={COLORS.WHITE} strokeWidth={1.8} />}
          </TouchableOpacity>
          <TouchableOpacity
            className="w-10 h-10 items-center justify-center"
            onPress={() => navigation.navigate('CafeOrders')}
            accessibilityRole="button"
            accessibilityLabel="My orders"
          >
            <Receipt size={22} color={COLORS.WHITE} strokeWidth={1.8} />
          </TouchableOpacity>
          <TouchableOpacity
            className="w-10 h-10 items-center justify-center"
            onPress={() => navigation.navigate('Wallet')}
            accessibilityRole="button"
            accessibilityLabel="Open wallet"
          >
            <Wallet size={22} color={COLORS.WHITE} strokeWidth={1.8} />
          </TouchableOpacity>
        </View>
      </View>

      {isSearching && (
        <View className="h-12 flex-row items-center bg-[#222222] border border-[#303030] rounded-xl px-3 mb-4">
          <Search size={18} color={COLORS.MUTED} />
          <TextInput
            style={{ flex: 1, color: COLORS.WHITE, fontSize: 14, marginLeft: 8, paddingVertical: 0 }}
            value={menu.searchText}
            onChangeText={menu.setSearchText}
            placeholder="Search drinks and bowls"
            placeholderTextColor={COLORS.MUTED}
            returnKeyType="search"
            autoCorrect={false}
            autoFocus
            accessibilityLabel="Search the menu"
          />
          {menu.searchText.length > 0 && (
            <TouchableOpacity onPress={() => menu.setSearchText('')} accessibilityRole="button" accessibilityLabel="Clear search">
              <X size={18} color={COLORS.MUTED} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <Text className="text-[10px] font-extrabold tracking-wider" style={{ color: COLORS.GREEN }}>
        FITPOD CAFE
      </Text>
      <Text className="text-white text-[28px] font-extrabold mt-2" style={{ lineHeight: 34 }} accessibilityRole="header">
        Good fuel. Great energy.
      </Text>
      <Text className="text-[#A0A0A0] text-sm mt-2 mb-5">{MOCK_CUSTOMER.firstName}, make your break a little better.</Text>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.BACKGROUND }} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.BACKGROUND} />

      {menu.isLoading ? (
        <View className="px-5">
          {header}
          <View className="items-center mt-10">
            <ActivityIndicator color={COLORS.GREEN} />
            <Text className="text-[#A0A0A0] text-xs mt-3">Loading the menu...</Text>
          </View>
        </View>
      ) : menu.loadError ? (
        <View className="px-5">
          {header}
          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-5">
            <Text className="text-sm" style={{ color: COLORS.DANGER }} accessibilityRole="alert">
              {menu.loadError}
            </Text>
            <TouchableOpacity className="mt-4 h-11 rounded-lg bg-[#B6FF00] items-center justify-center" onPress={menu.reload} accessibilityRole="button">
              <Text className="text-black font-bold text-xs">Try again</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <FlatList
          data={menu.visibleItems}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={{ justifyContent: 'space-between', marginBottom: 12 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View>
              {header}
              <View className="mb-4">
                <CategoryTabs tabs={menu.categoryTabs} selectedId={menu.selectedCategoryId} onSelect={menu.setSelectedCategoryId} />
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ width: '48%' }}>
              <CafeItemCard
                item={item}
                quantityInCart={cart.quantityOf(item.id)}
                onOpen={openDetails}
                onChangeQuantity={(drink, change) => (change > 0 ? cart.addItem(drink, 1) : cart.changeQuantity(drink.id, -1))}
              />
            </View>
          )}
          ListEmptyComponent={
            <View className="items-center mt-6">
              <Text className="text-[#A0A0A0] text-sm text-center">No drinks match your search.</Text>
              {menu.hasActiveFilters && (
                <TouchableOpacity className="mt-4 px-5 h-10 rounded-lg border border-[#B6FF00] items-center justify-center" onPress={menu.resetFilters} accessibilityRole="button">
                  <Text className="text-xs font-bold" style={{ color: COLORS.GREEN }}>
                    Clear filters
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      )}

      {cart.itemCount > 0 && <CartSummaryCard itemCount={cart.itemCount} total={cart.total} onPress={openCart} />}
    </SafeAreaView>
  );
};

export default CafeScreen;
