import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, TouchableOpacity, View } from 'react-native';
import Text from './AppText';

const GREEN = '#B6FF00';
const TIME_ZONE = 'Asia/Colombo';
const SLOT_GAP = 8;
const SLOT_HEIGHT = 56;

const getPeriod = (value) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hour: 'numeric',
    hour12: true,
  }).formatToParts(new Date(value));
  return parts.find((part) => part.type === 'dayPeriod')?.value?.toUpperCase() || 'AM';
};

const isUnavailable = (slot) => (
  slot.available === false
  || slot.isAvailable === false
  || slot.selectable === false
  || slot.isSelectable === false
  || ['BOOKED', 'UNAVAILABLE'].includes(String(slot.status || '').toUpperCase())
);

const BookingTimeSelector = ({
  slots = [],
  selectedStartTime,
  onSelectSlot,
  formatTime,
  formatPrice,
  loading = false,
  error = null,
}) => {
  const selectedPeriod = selectedStartTime ? getPeriod(selectedStartTime) : null;
  const [period, setPeriod] = useState(selectedPeriod || 'AM');
  const [gridWidth, setGridWidth] = useState(0);

  useEffect(() => {
    if (selectedPeriod) setPeriod(selectedPeriod);
  }, [selectedPeriod]);

  const periodSlots = useMemo(
    () => slots
      .filter((slot) => getPeriod(slot.startTime) === period)
      .sort((left, right) => new Date(left.startTime) - new Date(right.startTime)),
    [slots, period]
  );

  return (
    <View className="bg-[#171717] border border-[#303030] rounded-xl p-4">
      <View className="flex-row items-center justify-between mb-3">
        <Text className="text-white text-sm font-semibold">Select Starting Time</Text>
        <Text className="text-[#A0A0A0] text-[10px]">Available start times</Text>
      </View>

      <View className="flex-row bg-[#222222] border border-[#303030] rounded-lg p-1 mb-4">
        {['AM', 'PM'].map((option) => (
          <TouchableOpacity
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected: period === option }}
            onPress={() => setPeriod(option)}
            className={`flex-1 py-2 rounded-md items-center ${period === option ? 'bg-[#B6FF00]' : ''}`}
          >
            <Text className={`text-xs font-bold ${period === option ? 'text-black' : 'text-[#A0A0A0]'}`}>
              {option}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {error ? (
        <Text className="text-red-400 text-xs">{error}</Text>
      ) : loading ? (
        <View className="flex-row items-center py-3">
          <ActivityIndicator color={GREEN} />
          <Text className="text-[#A0A0A0] text-xs ml-3">Checking live availability...</Text>
        </View>
      ) : periodSlots.length === 0 ? (
        <Text className="text-[#A0A0A0] text-xs py-3">No available times</Text>
      ) : (
        <View
          className="flex-row flex-wrap"
          onLayout={({ nativeEvent }) => {
            const nextWidth = nativeEvent.layout.width;
            setGridWidth((current) => (
              Math.abs(current - nextWidth) > 1 ? nextWidth : current
            ));
          }}
        >
          {periodSlots.map((slot, index) => {
            const unavailable = isUnavailable(slot);
            const selected = !unavailable && selectedStartTime
              && new Date(selectedStartTime).getTime() === new Date(slot.startTime).getTime();
            const stateClass = selected
              ? 'bg-[#B6FF00] border-[#B6FF00]'
              : unavailable
                ? 'bg-[#3A1717] border-[#663030]'
                : 'bg-[#303030] border-[#303030]';
            const textClass = selected
              ? 'text-black'
              : unavailable
                ? 'text-[#F2A0A0]'
                : 'text-white';

            return (
              <TouchableOpacity
                key={slot.startTime}
                accessibilityRole="button"
                accessibilityState={{ selected: !!selected, disabled: unavailable }}
                disabled={unavailable}
                onPress={() => onSelectSlot(slot)}
                activeOpacity={0.8}
                style={{
                  width: gridWidth > 0 ? (gridWidth - SLOT_GAP * 3) / 4 : '23%',
                  height: SLOT_HEIGHT,
                  marginRight: index % 4 === 3 ? 0 : SLOT_GAP,
                  marginBottom: SLOT_GAP,
                }}
                className={`rounded-lg items-center justify-center border ${stateClass}`}
              >
                <Text className={`text-[10px] font-semibold ${textClass}`}>
                  {formatTime(slot.startTime)}
                </Text>
                {unavailable ? (
                  <Text className="text-[8px] text-[#F2A0A0] mt-1">
                    {String(slot.status || '').toUpperCase() === 'BOOKED' ? 'Booked' : 'Unavailable'}
                  </Text>
                ) : (
                  <Text className={`text-[8px] mt-1 ${selected ? 'text-black' : 'text-[#B6FF00]'}`}>
                    {formatPrice(slot.price, slot.currency)}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View className="flex-row flex-wrap items-center mt-2">
        {[
          { label: 'Selected', className: 'bg-[#B6FF00]' },
          { label: 'Available', className: 'bg-[#303030]' },
          { label: 'Booked', className: 'bg-[#3A1717]' },
        ].map((item) => (
          <View key={item.label} className="flex-row items-center mr-4 mb-1">
            <View className={`w-2 h-2 rounded-sm mr-1.5 ${item.className}`} />
            <Text className="text-[#A0A0A0] text-[9px]">{item.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
};

export default BookingTimeSelector;
