import React, { memo, useEffect, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import Text from './AppText';
import useHistoryReducedMotion from './useHistoryReducedMotion';

const GRIP = 'M29 15 Q42 9 55 15 Q58 17 56 20 L53 24 Q51 26 48 24 Q42 21 36 24 Q33 26 31 24 L28 20 Q26 17 29 15 Z';
const GRIP_ANGLES = [0, 120, 240];
const AnimatedLine = Animated.createAnimatedComponent(Line);
const LIFT = 18;
const STACK_TOP = 57;
const STATS = [
  ['completed', 'Completed', '#4ADE80'],
  ['upcoming', 'Upcoming', '#B6FF00'],
  ['cancelled', 'Cancelled', '#F87171'],
];

const PowerDisc = ({ turn, total, size }) => {
  const rotation = useAnimatedStyle(() => ({ transform: [{ rotate: (turn.value * 360) + 'deg' }] }));
  return (
    <View style={{ width: size, height: size }} className="shrink-0 items-center justify-center" accessible accessibilityLabel={total + ' total bookings'}>
      <Animated.View style={[StyleSheet.absoluteFill, rotation]}>
        <Svg width={size} height={size} viewBox="0 0 84 84">
          <Defs>
            <LinearGradient id="plate-face" x1="0%" y1="0%" x2="80%" y2="100%">
              <Stop offset="0" stopColor="#383B3B" />
              <Stop offset="0.44" stopColor="#202222" />
              <Stop offset="1" stopColor="#111212" />
            </LinearGradient>
            <Mask id="plate-grips" x="0" y="0" width="84" height="84">
              <Circle cx="42" cy="42" r="42" fill="#FFFFFF" />
              {GRIP_ANGLES.map((angle) => <Path key={angle} d={GRIP} fill="#000000" transform={'rotate(' + angle + ' 42 42)'} />)}
            </Mask>
          </Defs>
          <G mask="url(#plate-grips)">
            <Circle cx="42" cy="42" r="40.5" fill="#141515" stroke="#383B3B" strokeWidth="1" />
            <Path d="M8.1 19.8 A40.5 40.5 0 0 1 55.2 3.7" fill="none" stroke="#B6FF00" strokeOpacity={0.6} strokeWidth="1.2" strokeLinecap="round" />
            <Circle cx="42" cy="42" r="37.5" fill="url(#plate-face)" stroke="#454847" strokeWidth="1" />
            <Circle cx="42" cy="42" r="33.8" fill="none" stroke="#171919" strokeWidth="1" />
            {GRIP_ANGLES.map((angle) => (
              <Path key={angle} d={GRIP} fill="none" stroke="#646868" strokeWidth="2" transform={'rotate(' + angle + ' 42 42)'} />
            ))}
          </G>
        </Svg>
      </Animated.View>
      <View className="h-[40px] w-[40px] items-center justify-center rounded-full border border-[#454847] bg-[#111212] px-0.5">
        <Text className="text-center text-[18px] font-extrabold leading-[20px] text-white" adjustsFontSizeToFit numberOfLines={1}>{total}</Text>
        <Text className="text-center text-[6px] font-bold leading-[8px] text-[#A0A0A0]" adjustsFontSizeToFit numberOfLines={1}>BOOKINGS</Text>
      </View>
    </View>
  );
};

const Weight = ({ y, fill }) => (
  <G>
    <Rect x="10" y={y} width="28" height="4.6" rx="1" fill={fill} stroke="#484B4B" strokeWidth="0.45" />
    <Line x1="12" x2="36" y1={y + 1} y2={y + 1} stroke="#717575" strokeOpacity="0.48" strokeWidth="0.45" />
  </G>
);

const CableDrive = ({ progress, width }) => {
  const stack = useAnimatedStyle(() => ({ transform: [{ translateY: -LIFT * progress.value }] }));
  const cable = useAnimatedProps(() => ({ y2: STACK_TOP - LIFT * progress.value }));
  return (
    <View style={{ width, height: 86 }} className="shrink-0" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={width} height={86} viewBox="0 0 48 86" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="frame-metal" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor="#242626" />
            <Stop offset="0.5" stopColor="#414444" />
            <Stop offset="1" stopColor="#202222" />
          </LinearGradient>
        </Defs>
        <Rect x="4" y="4" width="40" height="79" rx="5" fill="#111313" stroke="#484B4B" />
        <Rect x="5" y="9" width="4" height="69" rx="1" fill="url(#frame-metal)" />
        <Rect x="39" y="9" width="4" height="69" rx="1" fill="url(#frame-metal)" />
        <Rect x="4" y="4" width="40" height="6" rx="2" fill="#282B2B" stroke="#454848" strokeWidth="0.7" />
        <Rect x="2" y="81" width="44" height="4" rx="1.5" fill="#292B2B" stroke="#484B4B" strokeWidth="0.7" />
        <Line x1="13" x2="13" y1="13" y2="80" stroke="#828686" strokeWidth="1.5" />
        <Line x1="35" x2="35" y1="13" y2="80" stroke="#828686" strokeWidth="1.5" />
        <Rect x="19" y="8" width="10" height="12" rx="2" fill="#282B2B" stroke="#515454" strokeWidth="0.7" />
        <Circle cx="24" cy="14" r="3.5" fill="#151717" stroke="#7A7D7D" strokeWidth="0.85" />
        <Circle cx="24" cy="14" r="1" fill="#767A7A" />
        <AnimatedLine x1={24} x2={24} y1={18} y2={STACK_TOP} animatedProps={cable} stroke="#A4A8A8" strokeWidth={0.85} />
        {[72, 77].map((y) => <Weight key={y} y={y} fill="#252727" />)}
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, stack]}>
        <Svg width={width} height={86} viewBox="0 0 48 86" preserveAspectRatio="none">
          <Rect x="22.5" y={STACK_TOP - 1} width="3" height="2.5" rx="0.6" fill="#767A7A" />
          {[STACK_TOP, 62, 67].map((y) => <Weight key={y} y={y} fill="#353838" />)}
          <Path d="M24 69.5 H29.4" stroke="#B6FF00" strokeWidth="1.1" strokeLinecap="round" />
          <Circle cx="29.6" cy="69.5" r="1.35" fill="#B6FF00" />
        </Svg>
      </Animated.View>
    </View>
  );
};

const RippleRing = ({ progress, phase, diameter }) => {
  const expansion = useAnimatedStyle(() => {
    const cycle = (progress.value + phase) % 1;
    return {
      opacity: Math.min(cycle * 12, 1) * (1 - cycle) ** 1.45 * 0.34,
      transform: [{ scale: 0.065 + cycle * 0.935 }],
    };
  }, [phase]);
  return (
    <Animated.View style={[styles.ring, { width: diameter, height: diameter, borderRadius: diameter / 2 }, expansion]}>
      <View style={styles.rippleGlow} />
    </Animated.View>
  );
};

const SummaryStats = ({ counts, compact }) => (
  <View className="flex-row mt-1.5">
    {STATS.map(([key, label, color]) => (
      <View key={key} className="min-w-0 flex-1 items-center" accessible accessibilityLabel={counts[key] + ' ' + label}>
        <Text className="text-center text-[16px] font-extrabold" style={{ color }}>{counts[key]}</Text>
        <Text className="text-center font-semibold" style={{ color, fontSize: compact ? 9 : 10 }}>{label}</Text>
      </View>
    ))}
  </View>
);

function BookingHistorySummary({ counts, focused, visible = true, onLayout }) {
  const turn = useSharedValue(0);
  const lift = useSharedValue(0);
  const ripple = useSharedValue(0);
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [layout, setLayout] = useState(null);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const reduced = useHistoryReducedMotion();
  const animate = focused && visible && foreground && !reduced;
  const width = layout?.width || windowWidth - 40;
  const compact = width < 310;
  const discSize = compact ? 76 : 82;
  const cableWidth = compact ? 45 : 48;
  const centerWidth = width - discSize - cableWidth - 24;
  const inlineStats = centerWidth >= 127 * fontScale;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    setForeground(AppState.currentState === 'active');
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!animate) return undefined;
    turn.value = withRepeat(withTiming(1, { duration: 18000, easing: Easing.linear }), -1);
    lift.value = withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }), -1, true);
    ripple.value = withRepeat(withTiming(1, { duration: 4000, easing: Easing.linear }), -1);
    return () => {
      cancelAnimation(turn);
      cancelAnimation(lift);
      cancelAnimation(ripple);
      turn.value = 0;
      lift.value = 0;
      ripple.value = 0;
    };
  }, [animate, lift, ripple, turn]);

  const layoutSummary = (event) => {
    const { width: nextWidth, height } = event.nativeEvent.layout;
    setLayout((previous) => previous?.width === nextWidth && previous.height === height ? previous : { width: nextWidth, height });
    onLayout?.(event);
  };

  return (
    <View onLayout={layoutSummary} className="mb-3 mt-3 min-h-[110px] justify-center overflow-hidden rounded-2xl border border-[#303030] bg-[#171717] px-1.5 py-2">
      {animate && layout && (
        <View pointerEvents="none" style={styles.rippleLayer} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[0, 1 / 3, 2 / 3].map((phase) => (
            <RippleRing key={phase} progress={ripple} phase={phase} diameter={Math.ceil(Math.hypot(layout.width, layout.height))} />
          ))}
        </View>
      )}
      <View className="flex-row items-center gap-1">
        <PowerDisc turn={turn} total={counts.total} size={discSize} />
        <View className="min-w-0 flex-1">
          <Text className="text-center text-[9px] font-bold tracking-wide text-[#A0A0A0]">YOUR BOOKING HISTORY</Text>
          <Text className="mt-1 text-center text-[15px] font-extrabold text-white">Every session counts.</Text>
          {inlineStats && <SummaryStats counts={counts} compact={centerWidth < 160} />}
        </View>
        <CableDrive progress={lift} width={cableWidth} />
      </View>
      {!inlineStats && <SummaryStats counts={counts} compact={false} />}
    </View>
  );
}

const styles = StyleSheet.create({
  rippleLayer: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1.1, borderColor: '#B6FF00' },
  rippleGlow: { ...StyleSheet.absoluteFill, borderRadius: 999, borderWidth: 2.5, borderColor: 'rgba(182,255,0,0.18)' },
});

export default memo(BookingHistorySummary);
