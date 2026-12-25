import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Volume2, VolumeX } from 'lucide-react-native';
import Animated, {
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { formatDuration } from '../../utils/formatDuration';
import useTimeWheelFeedback from './useTimeWheelFeedback';

const GREEN = '#B6FF00';
const formatter = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo',
});

function nearestRow(offset, height, length) {
  'worklet';
  return Math.max(0, Math.min(length - 1, Math.round(offset / height)));
}

const RollerRow = memo(({ value, index, offset, detent, rowHeight, reduced, hasSelection, onPress, disabled }) => {
  const face = useAnimatedStyle(() => {
    const distance = index - offset.value / rowHeight;
    if (Math.abs(distance) >= 1.84) return { opacity: 0 };
    const angle = Math.max(-1.27, Math.min(1.27, distance * 0.64));
    const depth = Math.cos(angle);
    return {
      color: hasSelection.value && Math.abs(distance) <= 0.5 ? GREEN : '#D5D9DC',
      opacity: (0.26 + depth * 0.74) * Math.max(0, Math.min(1, (1.84 - Math.abs(distance)) / 0.45)),
      transform: [
        { perspective: 680 },
        { translateY: reduced ? 0 : (Math.sin(angle) / 0.64 - distance + detent.value * depth) * rowHeight },
        { rotateX: `${reduced ? 0 : -angle * 180 / Math.PI}deg` },
        { scale: reduced ? 1 : 0.78 + depth * 0.22 },
      ],
    };
  });
  const [time, period] = formatter.format(value).split(/\s+/);

  return (
    <Pressable style={[styles.row, { height: rowHeight }]} disabled={disabled} onPress={() => onPress(index)} accessible={false}>
      <Animated.Text style={[styles.time, face]} numberOfLines={1} adjustsFontSizeToFit>
        {time}<Text style={styles.period}>{` ${period}`}</Text>
      </Animated.Text>
    </Pressable>
  );
});

const Roller = ({ label, values, selected, onSelect, onBusy, feedback, disabled, loading, reduced, rowHeight, emptyLabel }) => {
  const list = useAnimatedRef();
  const selectedIndex = values.findIndex((value) => value.getTime() === selected?.getTime());
  const initialOffset = useRef({ x: 0, y: Math.max(0, selectedIndex) * rowHeight });
  const offset = useSharedValue(initialOffset.current.y);
  const detent = useSharedValue(0);
  const hasSelection = useSharedValue(selectedIndex >= 0);
  const gesture = useSharedValue(0);
  const phase = useSharedValue(0);
  const lastMovement = useSharedValue(0);
  const lastRow = useSharedValue(-1);
  const current = useRef({});
  const mounted = useRef(false);
  const liveGesture = useRef(0);

  useLayoutEffect(() => {
    current.current = { onSelect, onBusy, feedback, values, disabled };
  }, [onSelect, onBusy, feedback, values, disabled]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      current.current.onBusy(false);
    };
  }, []);

  useLayoutEffect(() => {
    const position = Math.max(selectedIndex, 0) * rowHeight;
    phase.value = 0;
    hasSelection.value = selectedIndex >= 0;
    offset.value = position;
    list.current?.scrollTo({ y: position, animated: false });
  }, [hasSelection, list, offset, phase, rowHeight, selectedIndex]);

  const dragStarted = useCallback((id) => {
    if (!mounted.current || current.current.disabled) return;
    liveGesture.current = id;
    current.current.onBusy(true);
  }, []);

  const crossedRow = useCallback((id) => {
    if (mounted.current && liveGesture.current === id && !current.current.disabled) current.current.feedback(false);
  }, []);

  const commit = useCallback((index, id) => {
    if (!mounted.current || liveGesture.current !== id) return;
    liveGesture.current = 0;
    const { onSelect: select, feedback: playFeedback, values: options, disabled: locked, onBusy: setBusy } = current.current;
    if (!locked && options[index]) {
      select(options[index]);
      playFeedback(true);
    }
    setBusy(false);
  }, []);

  const length = values.length;
  const settle = () => {
    'worklet';
    const index = nearestRow(offset.value, rowHeight, length);
    const position = index * rowHeight;
    phase.value = 0;
    offset.value = position;
    scrollTo(list, 0, position, false);
    if (!reduced) detent.value = withSequence(withTiming(0.045, { duration: 55 }), withTiming(0, { duration: 125 }));
    scheduleOnRN(commit, index, gesture.value);
  };

  const scrollHandler = useAnimatedScrollHandler({
    onBeginDrag: (event) => {
      if (disabled || length < 2) return;
      gesture.value += 1;
      phase.value = 1;
      detent.value = 0;
      hasSelection.value = true;
      lastRow.value = nearestRow(event.contentOffset.y, rowHeight, length);
      scheduleOnRN(dragStarted, gesture.value);
    },
    onScroll: (event) => {
      offset.value = event.contentOffset.y;
      if (phase.value === 0) return;
      lastMovement.value = Date.now();
      const row = nearestRow(offset.value, rowHeight, length);
      if (row !== lastRow.value) {
        lastRow.value = row;
        scheduleOnRN(crossedRow, gesture.value);
      }
    },
    onEndDrag: () => {
      if (phase.value !== 1) return;
      phase.value = 2;
      lastMovement.value = Date.now();
    },
    onMomentumEnd: (event) => {
      if (phase.value !== 2) return;
      offset.value = event.contentOffset.y;
      settle();
    },
  });

  // Some short drags never emit momentum-end, even when native snapping runs.
  useFrameCallback(() => {
    if (phase.value === 2 && Date.now() - lastMovement.value >= 130) settle();
  });

  const selectRow = useCallback((index) => {
    if (disabled || !values[index] || liveGesture.current) return;
    const position = index * rowHeight;
    list.current?.scrollTo({ y: position, animated: false });
    offset.value = position;
    hasSelection.value = true;
    if (!reduced) detent.value = withSequence(withTiming(0.045, { duration: 55 }), withTiming(0, { duration: 125 }));
    onSelect(values[index]);
    feedback(true);
  }, [disabled, values, rowHeight, list, offset, hasSelection, reduced, detent, onSelect, feedback]);

  const available = !loading && length > 0;
  return (
    <View style={styles.column}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[styles.roller, { height: rowHeight * 3 }]}
        accessible={available}
        accessibilityRole={available && !disabled ? 'adjustable' : undefined}
        accessibilityLabel={label}
        accessibilityValue={{ text: selected ? formatter.format(selected) : 'No time selected' }}
        accessibilityActions={available && !disabled ? [{ name: 'increment' }, { name: 'decrement' }] : []}
        onAccessibilityAction={({ nativeEvent }) => {
          const next = selectedIndex + (nativeEvent.actionName === 'increment' ? 1 : -1);
          selectRow(Math.max(0, Math.min(length - 1, next)));
        }}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="roller-surface" x1="0%" y1="0%" x2="0%" y2="100%">
                <Stop offset="0" stopColor="#000000" />
                <Stop offset="0.36" stopColor="#161819" />
                <Stop offset="0.49" stopColor="#202324" />
                <Stop offset="0.72" stopColor="#141617" />
                <Stop offset="1" stopColor="#000000" />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#roller-surface)" />
          </Svg>
        </View>
        {available ? (
          <Animated.ScrollView
            ref={list}
            contentOffset={initialOffset.current}
            contentContainerStyle={{ paddingVertical: rowHeight }}
            scrollEnabled={!disabled && length > 1}
            nestedScrollEnabled
            bounces={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={false}
            snapToInterval={rowHeight}
            decelerationRate="fast"
            scrollEventThrottle={16}
            onScroll={scrollHandler}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            {values.map((value, index) => (
              <RollerRow key={value.getTime()} {...{ value, index, offset, detent, rowHeight, reduced, hasSelection, disabled }} onPress={selectRow} />
            ))}
          </Animated.ScrollView>
        ) : (
          <View style={styles.empty}>
            {loading ? <ActivityIndicator accessibilityLabel="Checking availability" color={GREEN} />
              : <Text style={styles.muted}>{emptyLabel}</Text>}
          </View>
        )}
      </View>
    </View>
  );
};

const timeKey = (times) => times.map((time) => time.getTime()).join(',');

export default function StealthTimePicker({
  startOptions, endOptions, selectedStart, selectedEnd, onSelectStart, onSelectEnd,
  onBusyChange, loading, disabled, active, availabilityError, unavailableMessage, retry,
}) {
  const initialReduced = useReducedMotion();
  const [reduced, setReduced] = useState(initialReduced);
  const { fontScale } = useWindowDimensions();
  const rowHeight = Math.round(49 * Math.max(1, Math.min(fontScale, 1.8)));
  const [startBusy, setStartBusy] = useState(false);
  const [endBusy, setEndBusy] = useState(false);
  const { canPlaySound, soundOn, toggleSound, feedback } = useTimeWheelFeedback(active && !disabled);

  useEffect(() => {
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => subscription.remove();
  }, []);

  useLayoutEffect(() => { onBusyChange(startBusy || endBusy); }, [onBusyChange, startBusy, endBusy]);

  const ends = endOptions.map((option) => option.endTime);
  const duration = selectedEnd && endOptions.find((option) => option.endTime.getTime() === selectedEnd.getTime())?.duration.durationMinutes;
  return (
    <View>
      <View style={styles.rollers}>
        <Roller
          key={`start:${loading}:${disabled}:${rowHeight}:${timeKey(startOptions)}`}
          label="START TIME"
          values={startOptions}
          selected={selectedStart}
          onSelect={onSelectStart}
          onBusy={setStartBusy}
          disabled={disabled || endBusy}
          emptyLabel="No available starts"
          {...{ loading, reduced, rowHeight, feedback }}
        />
        <Roller
          key={`end:${loading}:${disabled}:${rowHeight}:${selectedStart?.getTime()}:${timeKey(ends)}`}
          label="END TIME"
          values={ends}
          selected={selectedEnd}
          onSelect={(value) => onSelectEnd(endOptions.find((option) => option.endTime.getTime() === value.getTime()))}
          onBusy={setEndBusy}
          disabled={disabled || startBusy}
          emptyLabel={selectedStart ? 'No available ends' : 'Choose a start time'}
          {...{ loading, reduced, rowHeight, feedback }}
        />
      </View>
      <View style={styles.summary}>
        <Text style={styles.muted}>DURATION</Text>
        <View style={styles.summaryActions}>
          <Text style={styles.duration}>{formatDuration(duration) || '—'}</Text>
          {canPlaySound && (
            <Pressable onPress={toggleSound} accessibilityRole="switch" accessibilityLabel="Time picker sound" accessibilityState={{ checked: soundOn }} style={styles.sound}>
              {soundOn ? <Volume2 size={17} color="#C3C7C9" /> : <VolumeX size={17} color="#A0A0A0" />}
            </Pressable>
          )}
        </View>
      </View>
      {availabilityError && retry && <Pressable accessibilityRole="button" onPress={retry}>
        <Text style={styles.notice}>Refresh booking options</Text>
      </Pressable>}
      {availabilityError || unavailableMessage ? (
        <Text style={[styles.notice, availabilityError && styles.error]}>{availabilityError || unavailableMessage}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rollers: { flexDirection: 'row', gap: 12 },
  column: { flex: 1, minWidth: 0 },
  label: { color: '#A0A6A9', fontSize: 10, fontWeight: '700', letterSpacing: 1.3, textAlign: 'center', marginBottom: 7 },
  roller: { overflow: 'hidden', backgroundColor: '#000000' },
  row: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  time: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'], includeFontPadding: false },
  period: { fontSize: 10, fontWeight: '600' },
  empty: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  muted: { color: '#A0A6A9', fontSize: 11, fontWeight: '600', textAlign: 'center' },
  summary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  summaryActions: { flex: 1, minWidth: 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  duration: { color: GREEN, fontSize: 14, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  notice: { color: '#A0A6A9', fontSize: 12, marginBottom: 8 },
  error: { color: '#F87171' },
  sound: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
