import React, { useMemo } from 'react';
import { PanResponder, TouchableOpacity, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import Text from './AppText';

const GREEN = '#B6FF00';
const MUTED = '#777777';

const getDurationTitle = ({ displayLabel, durationMinutes }) => {
  const label = String(displayLabel || '').trim();
  const isMinutesOnly = /^\d+(?:\.\d+)?\s*(?:minutes?|mins?)$/i.test(label);
  const isTimeFormat = /^\d{1,2}:\d{2}$/.test(label);

  if (label && !isMinutesOnly && !isTimeFormat) return label;

  const hours = Number(durationMinutes) / 60;
  return `${hours} ${hours === 1 ? 'Hour' : 'Hours'}`;
};

const DurationSelector = ({
  durations = [],
  selectedDurationId,
  onSelectDuration,
  loading = false,
  error = null,
}) => {
  const sortedDurations = useMemo(
    () => [...durations].sort((left, right) => (
      Number(left.sortOrder) - Number(right.sortOrder)
    )),
    [durations]
  );
  const selectedIndex = sortedDurations.findIndex(
    (duration) => duration.id === selectedDurationId
  );
  const selectedDuration = selectedIndex >= 0 ? sortedDurations[selectedIndex] : null;

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, gestureState) => (
      Math.abs(gestureState.dx) > 12
      && Math.abs(gestureState.dx) > Math.abs(gestureState.dy)
    ),
    onPanResponderRelease: (_, gestureState) => {
      if (Math.abs(gestureState.dx) < 30 || selectedIndex < 0) return;
      const nextIndex = gestureState.dx < 0
        ? Math.min(selectedIndex + 1, sortedDurations.length - 1)
        : Math.max(selectedIndex - 1, 0);
      const nextDuration = sortedDurations[nextIndex];
      if (nextDuration && nextDuration.id !== selectedDurationId) {
        onSelectDuration(nextDuration.id);
      }
    },
  }), [onSelectDuration, selectedDurationId, selectedIndex, sortedDurations]);

  const selectAt = (index) => {
    const duration = sortedDurations[index];
    if (duration && duration.id !== selectedDurationId) {
      onSelectDuration(duration.id);
    }
  };

  if (error) {
    return <Text className="text-red-400 text-xs">{error}</Text>;
  }
  if (loading) {
    return <Text className="text-[#A0A0A0] text-xs">Loading session durations...</Text>;
  }
  if (sortedDurations.length === 0) {
    return <Text className="text-[#A0A0A0] text-xs">No session durations are currently available.</Text>;
  }
  if (!selectedDuration) {
    return <Text className="text-[#A0A0A0] text-xs">Select a session duration.</Text>;
  }

  return (
    <View className="bg-[#222222] border border-[#303030] rounded-xl px-2 py-3">
      <View className="flex-row items-center">
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Previous duration"
          disabled={selectedIndex <= 0}
          onPress={() => selectAt(selectedIndex - 1)}
          className="w-10 h-12 items-center justify-center"
          hitSlop={8}
        >
          <ChevronLeft size={22} color={selectedIndex > 0 ? GREEN : MUTED} />
        </TouchableOpacity>

        <View
          className="flex-1 min-h-[54px] items-center justify-center"
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={selectedDuration.displayLabel}
          accessibilityHint="Swipe left or right to change duration"
          {...panResponder.panHandlers}
        >
          <Text className="text-white text-lg font-bold text-center">
            {getDurationTitle(selectedDuration)}
          </Text>
          <Text className="text-[#A0A0A0] text-[10px] mt-1">
            {selectedDuration.durationMinutes} minutes
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Next duration"
          disabled={selectedIndex >= sortedDurations.length - 1}
          onPress={() => selectAt(selectedIndex + 1)}
          className="w-10 h-12 items-center justify-center"
          hitSlop={8}
        >
          <ChevronRight
            size={22}
            color={selectedIndex < sortedDurations.length - 1 ? GREEN : MUTED}
          />
        </TouchableOpacity>
      </View>

      {sortedDurations.length > 1 && (
        <View className="flex-row items-center justify-center mt-2">
          {sortedDurations.map((duration, index) => (
            <TouchableOpacity
              key={duration.id}
              accessibilityRole="button"
              accessibilityLabel={`Select ${duration.displayLabel}`}
              onPress={() => selectAt(index)}
              className="px-1.5 py-1"
              hitSlop={4}
            >
              <View
                className={`w-1.5 h-1.5 rounded-full ${
                  index === selectedIndex ? 'bg-[#B6FF00]' : 'bg-[#555555]'
                }`}
              />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

export default DurationSelector;
