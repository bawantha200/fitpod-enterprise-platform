/**
 * CategoryTabs.js  (View component)
 * The pill-shaped tab strip under the title (All, Smoothies, Bowls,
 * Coffee). The tabs share the width; if there are too many for the
 * screen the strip scrolls sideways.
 */
import React from 'react';
import { ScrollView, TouchableOpacity, View } from 'react-native';
import Text from './CafeText';

const CategoryTabs = ({ tabs, selectedId, onSelect }) => (
  <View className="rounded-2xl bg-[#171717] border border-[#303030] p-1">
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
    >
      {tabs.map((tab) => {
        const selected = tab.id === selectedId;
        return (
          <TouchableOpacity
            key={tab.id}
            className={`rounded-xl items-center justify-center ${selected ? 'bg-[#B6FF00]' : ''}`}
            style={{ flexGrow: 1, paddingHorizontal: 16, paddingVertical: 12 }}
            onPress={() => onSelect(tab.id)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tab.name} category`}
          >
            <Text className={`text-[13px] font-semibold ${selected ? 'text-black' : 'text-[#A0A0A0]'}`}>{tab.name}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  </View>
);

export default CategoryTabs;
