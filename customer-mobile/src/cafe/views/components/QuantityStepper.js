/**
 * QuantityStepper.js  (View component)
 * A "- 2 +" control (minus white, plus lime, as in Figma).
 *   wide  - stretches across a menu card (minus left, number centre, plus right)
 *   min   - the lowest number (0 lets the minus take an item out of the cart)
 *   label - the item name, used only for screen readers
 */
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import Text from './CafeText';
import { COLORS } from '../../constants/cafeTheme';

const QuantityStepper = ({ value, min = 1, max, label, wide = false, onDecrease, onIncrease }) => {
  const canDecrease = value > min;
  const canIncrease = value < max;

  return (
    <View
      className={`flex-row items-center ${wide ? 'justify-between' : ''}`}
      accessibilityRole="adjustable"
      accessibilityLabel={`Quantity of ${label}`}
      accessibilityValue={{ text: String(value) }}
    >
      <TouchableOpacity
        className="w-10 h-10 items-center justify-center"
        style={{ opacity: canDecrease ? 1 : 0.35 }}
        disabled={!canDecrease}
        onPress={onDecrease}
        accessibilityRole="button"
        accessibilityLabel={`Decrease quantity of ${label}`}
      >
        <Minus size={18} color={COLORS.WHITE} strokeWidth={2} />
      </TouchableOpacity>

      <Text className={`text-white text-sm font-bold text-center ${wide ? '' : 'w-7'}`}>{value}</Text>

      <TouchableOpacity
        className="w-10 h-10 items-center justify-center"
        style={{ opacity: canIncrease ? 1 : 0.35 }}
        disabled={!canIncrease}
        onPress={onIncrease}
        accessibilityRole="button"
        accessibilityLabel={`Increase quantity of ${label}`}
      >
        <Plus size={18} color={COLORS.GREEN} strokeWidth={2.4} />
      </TouchableOpacity>
    </View>
  );
};

export default QuantityStepper;
