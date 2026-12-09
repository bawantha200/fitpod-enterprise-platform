import React, { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import Text from './AppText';

const ROW_HEIGHT = 42;
const TIME_ZONE = 'Asia/Colombo';

const formatTime = (value) => new Date(value).toLocaleTimeString('en-US', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const formatDuration = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 30) return `${hours + 0.5} HOURS`;
  return [hours ? `${hours} ${hours === 1 ? 'HOUR' : 'HOURS'}` : null,
    remainder ? `${remainder} MIN` : null].filter(Boolean).join(' ');
};

const TimeWheel = ({ label, options, selectedValue, onSelect, emptyText, loading }) => {
  const listRef = useRef(null);
  const selectedIndex = useMemo(() => options.findIndex((option) => (
    option.value.getTime() === selectedValue?.getTime()
  )), [options, selectedValue]);

  useEffect(() => {
    if (selectedIndex >= 0) {
      listRef.current?.scrollTo({ y: selectedIndex * ROW_HEIGHT, animated: false });
    }
  }, [selectedIndex, options.length]);

  const onScrollEnd = (event) => {
    const index = Math.max(0, Math.min(options.length - 1,
      Math.round(event.nativeEvent.contentOffset.y / ROW_HEIGHT)));
    if (options[index]) onSelect(options[index].value);
  };

  return (
    <View className="flex-1 min-w-0">
      <Text className="text-[#A0A0A0] text-[10px] font-bold tracking-widest text-center mb-2">{label}</Text>
      <View className="h-[126px] overflow-hidden rounded-xl border border-[#303030] bg-[#222222]">
        {loading ? (
          <View className="flex-1 items-center justify-center"><ActivityIndicator color="#B6FF00" /></View>
        ) : options.length === 0 ? (
          <View className="flex-1 items-center justify-center px-2"><Text className="text-[#777777] text-[10px] text-center">{emptyText}</Text></View>
        ) : (
          <>
            <View pointerEvents="none" className="absolute z-10 left-1 right-1 top-[42px] h-[42px] rounded-lg border border-[#B6FF00] bg-[#B6FF00]/10" />
            <ScrollView
              ref={listRef}
              nestedScrollEnabled
              contentContainerStyle={{ paddingVertical: ROW_HEIGHT }}
              showsVerticalScrollIndicator={false}
              snapToInterval={ROW_HEIGHT}
              decelerationRate="fast"
              onMomentumScrollEnd={onScrollEnd}
              onScrollEndDrag={(event) => {
                if (Math.abs(event.nativeEvent.velocity?.y || 0) < 0.01) onScrollEnd(event);
              }}
            >
              {options.map((item, index) => {
                const distance = selectedIndex < 0 ? 3 : Math.abs(index - selectedIndex);
                return (
                  <View key={String(item.value.getTime())} style={{ height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', opacity: distance === 0 ? 1 : distance === 1 ? 0.55 : 0.28 }}>
                    <Text className={`font-bold ${distance === 0 ? 'text-[#B6FF00] text-base' : 'text-white text-xs'}`}>
                      {formatTime(item.value)}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>
            <View pointerEvents="none" className="absolute top-0 left-0 right-0 h-8 bg-[#222222]/50" />
            <View pointerEvents="none" className="absolute bottom-0 left-0 right-0 h-8 bg-[#222222]/50" />
          </>
        )}
      </View>
    </View>
  );
};

const BookingTimeWheels = ({ startOptions = [], endOptions = [], selectedStartTime, selectedEndTime, onSelectStart, onSelectEnd, loading = false }) => (
  <View>
    <View className="flex-row gap-3">
      <TimeWheel
        label="START TIME"
        options={startOptions.map((value) => ({ value }))}
        selectedValue={selectedStartTime}
        onSelect={onSelectStart}
        emptyText="No available start times"
        loading={loading}
      />
      <TimeWheel
        label="END TIME"
        options={endOptions.map((option) => ({ value: option.endTime }))}
        selectedValue={selectedEndTime}
        onSelect={(endTime) => onSelectEnd(endOptions.find((option) => option.endTime.getTime() === endTime.getTime()))}
        emptyText={selectedStartTime ? 'Choose another start time' : 'Select a start time first'}
        loading={loading}
      />
    </View>
    <View className="mt-3 rounded-xl bg-[#171717] px-4 py-3 flex-row items-center justify-between">
      <Text className="text-[#A0A0A0] text-[10px] font-bold tracking-wider">DURATION</Text>
      <Text className="text-[#B6FF00] text-sm font-bold">
        {(() => {
          const choice = endOptions.find((option) => option.endTime.getTime() === selectedEndTime?.getTime());
          return choice ? formatDuration(Number(choice.duration.durationMinutes)) : '--';
        })()}
      </Text>
    </View>
  </View>
);

export default BookingTimeWheels;
