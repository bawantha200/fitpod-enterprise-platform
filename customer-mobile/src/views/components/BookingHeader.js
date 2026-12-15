import React from 'react';
import { View } from 'react-native';
import Text from './AppText';

const BookingHeader = ({ title }) => (
  <View className="border-b border-[#303030] px-5 py-4">
    <View className="min-h-10 flex-row items-center gap-2">
      <View className="w-1/5 max-w-[52px]" />

      <Text
        className="min-w-0 flex-1 text-center text-[22px] font-extrabold tracking-tight text-white"
        accessibilityRole="header"
      >
        {title}
      </Text>

      <Text
        className="w-1/5 max-w-[52px] text-right text-[14px] font-extrabold tracking-tight text-white"
        accessibilityLabel=".FitPod"
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        <Text className="text-[#B6FF00]">.</Text>FitPod
      </Text>
    </View>
  </View>
);

export default BookingHeader;
