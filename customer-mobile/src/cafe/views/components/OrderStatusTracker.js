/**
 * OrderStatusTracker.js  (View component)
 * The Received / Preparing / Ready row on the tracking screen (as in
 * Figma). Done steps are lime with a tick, the current step is lime with
 * its icon, and the steps to come are grey.
 *   steps - from getTrackerSteps(order)
 */
import React from 'react';
import { View } from 'react-native';
import { Check, Coffee, ShoppingBag } from 'lucide-react-native';
import Text from './CafeText';
import { COLORS } from '../../constants/cafeTheme';

const STEP_ICONS = { received: Check, preparing: Coffee, ready: ShoppingBag };

const OrderStatusTracker = ({ steps }) => (
  <View className="flex-row justify-between mt-5">
    {steps.map((step) => {
      const Icon = step.state === 'done' ? Check : STEP_ICONS[step.key];
      const active = step.state !== 'upcoming';
      return (
        <View
          key={step.key}
          className="flex-1 items-center"
          accessible
          accessibilityLabel={`${step.label}: ${step.state === 'done' ? 'done' : step.state === 'current' ? 'now' : 'not yet'}. ${step.caption}`}
        >
          <View className={`w-10 h-10 rounded-full items-center justify-center ${active ? 'bg-[#B6FF00]' : 'bg-[#252525]'}`}>
            <Icon size={20} color={active ? COLORS.BACKGROUND : COLORS.MUTED} strokeWidth={2.2} />
          </View>
          <Text className={`text-xs mt-2 ${step.state === 'current' ? 'text-white font-bold' : step.state === 'done' ? 'text-white font-medium' : 'text-[#A0A0A0]'}`}>
            {step.label}
          </Text>
          <Text className="text-[#777777] text-[10px] mt-1 text-center">{step.caption}</Text>
        </View>
      );
    })}
  </View>
);

export default OrderStatusTracker;
