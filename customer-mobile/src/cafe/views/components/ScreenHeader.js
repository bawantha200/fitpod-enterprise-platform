/**
 * ScreenHeader.js  (View component)
 * Title bar of the screens that open on top of the tabs: a back arrow,
 * the title, and the small lime "FitPod" mark on the right (as in Figma).
 */
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { ArrowLeft } from 'lucide-react-native';
import Text from './CafeText';
import { COLORS } from '../../constants/cafeTheme';

const ScreenHeader = ({ title, onBack }) => (
  <View className="flex-row items-center justify-between px-5 pt-4 pb-3">
    <View className="flex-row items-center">
      <TouchableOpacity
        className="w-10 h-10 items-center justify-center -ml-2"
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <ArrowLeft size={24} color={COLORS.WHITE} strokeWidth={1.8} />
      </TouchableOpacity>
      <Text className="text-white text-lg font-semibold ml-2" accessibilityRole="header">
        {title}
      </Text>
    </View>
    <Text className="text-[13px] font-extrabold" style={{ color: COLORS.GREEN }}>
      FitPod
    </Text>
  </View>
);

export default ScreenHeader;
