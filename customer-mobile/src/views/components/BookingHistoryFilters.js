import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import {
  Calendar, CalendarCheck, CalendarClock, CalendarDays, CalendarFold, CalendarRange, Check,
  ChevronDown, ChevronUp, CircleCheck, CircleX, Clock, History, Layers, TimerOff, User, Users,
} from 'lucide-react-native';
import {
  BOOKING_TIME_ZONE, DATE_MODES, DATE_OPTIONS, DEFAULT_HISTORY_FILTERS, STATUS_OPTIONS, TYPE_OPTIONS,
  bookingDateKey, formatHistoryDate, pickerDate, validDateRange,
} from '../../utils/bookingHistory';
import Text from './AppText';
import useHistoryReducedMotion from './useHistoryReducedMotion';

const LIME = '#B6FF00';
const MUTED = '#A0A0A0';
const TYPE_STYLES = { all: [Layers, MUTED], SOLO: [User, LIME], SHARED: [Users, '#60A5FA'] };
const STATUS_STYLES = {
  all: [Layers, MUTED], upcoming: [CalendarClock, LIME], CONFIRMED: [CalendarCheck, LIME],
  COMPLETED: [CircleCheck, '#4ADE80'], PENDING: [Clock, '#FB923C'], CANCELLED: [CircleX, '#F87171'],
  EXPIRED: [TimerOff, '#F87171'],
};
const DATE_ICONS = {
  all: Calendar, today: CalendarCheck, yesterday: History, week: CalendarDays,
  month: CalendarFold, last30: CalendarClock, custom: CalendarRange,
};
const DATE_PRESET_ROWS = [DATE_OPTIONS.slice(0, 2), DATE_OPTIONS.slice(2, 4), DATE_OPTIONS.slice(4, 6)];

const optionLabel = (options, selected) => options.find(([value]) => value === selected)?.[1];
const dateLabel = (key) => key ? formatHistoryDate(pickerDate(key)) : 'Choose date';

const Dropdown = ({ label, value, onPress, expanded }) => (
  <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityState={{ expanded }} onPress={onPress} className="min-h-11 min-w-0 flex-1 flex-row items-center justify-between gap-2 rounded-xl border bg-[#171717] px-3 py-2" style={{ borderColor: expanded ? LIME : '#303030' }}>
    <Text className="min-w-0 flex-1 text-xs font-semibold text-white">{value}</Text>
    {expanded ? <ChevronUp size={15} color={LIME} /> : <ChevronDown size={15} color={MUTED} />}
  </TouchableOpacity>
);

const FilterOption = ({ label, icon: Icon, color, selected, onPress, grid }) => (
  <TouchableOpacity
    accessibilityRole="button"
    accessibilityState={{ selected }}
    onPress={onPress}
    className={`min-h-11 min-w-0 flex-row items-center gap-2 rounded-lg px-2 py-1.5 ${grid ? 'flex-1 border border-[#303030]' : ''}`}
    style={{ backgroundColor: selected ? '#B6FF0017' : grid ? '#222222' : 'transparent' }}
  >
    <View className="h-6 w-6 shrink-0 items-center justify-center rounded-md" style={{ backgroundColor: `${color}22` }}>
      <Icon size={14} color={color} />
    </View>
    <Text className="min-w-0 flex-1 text-xs font-semibold" style={{ color: selected && grid ? LIME : color }}>{label}</Text>
    {selected && (!grid || label === 'Custom date range') && <Check size={14} color={LIME} />}
  </TouchableOpacity>
);

export default function BookingHistoryFilters({ filters, setFilters, now }) {
  const [menu, setMenu] = useState(null);
  const [draft, setDraft] = useState(filters);
  const [editingDate, setEditingDate] = useState(null);
  const reduced = useHistoryReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;
  const transition = useRef(null);
  const closing = useRef(false);
  const finishClose = useCallback(() => {
    closing.current = false;
    setEditingDate(null);
    setMenu(null);
  }, []);
  const open = (kind) => {
    if (menu) return;
    if (kind === 'date') setDraft(filters);
    progress.setValue(reduced ? 1 : 0);
    setMenu(kind);
  };
  const onShow = () => {
    if (closing.current) return;
    if (reduced) {
      progress.setValue(1);
      return;
    }
    transition.current = Animated.timing(progress, { toValue: 1, duration: 150, easing: Easing.out(Easing.quad), useNativeDriver: true });
    transition.current.start();
  };
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    transition.current?.stop();
    if (reduced) {
      finishClose();
      return;
    }
    transition.current = Animated.timing(progress, { toValue: 0, duration: 110, easing: Easing.in(Easing.quad), useNativeDriver: true });
    transition.current.start(({ finished }) => { if (finished) finishClose(); });
  };
  useEffect(() => () => transition.current?.stop(), []);
  useEffect(() => {
    if (!menu || !reduced) return;
    transition.current?.stop();
    if (closing.current) finishClose();
    else progress.setValue(1);
  }, [finishClose, menu, progress, reduced]);
  const isDate = menu === 'date';
  const options = menu === 'type' ? TYPE_OPTIONS : menu === 'status' ? STATUS_OPTIONS : DATE_OPTIONS;
  const selected = isDate ? draft.period : filters[menu];
  const title = menu === 'type' ? 'Booking type' : menu === 'status' ? 'Booking status' : 'Date filter';
  const custom = isDate && draft.period === 'custom';
  const rangeValid = validDateRange(draft.from, draft.to);
  const hasBothDates = Boolean(draft.from && draft.to);
  const updateDraft = (field, value) => setDraft((previous) => ({ ...previous, [field]: value }));
  const rangeLabel = filters.period === 'custom'
    ? `${dateLabel(filters.from)} – ${dateLabel(filters.to)}` : optionLabel(DATE_OPTIONS, filters.period);

  const openDate = (field) => {
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: pickerDate(draft[field] || bookingDateKey(now)), mode: 'date', timeZoneName: BOOKING_TIME_ZONE,
        onValueChange: (_, date) => updateDraft(field, bookingDateKey(date)),
      });
    } else {
      setEditingDate((current) => current === field ? null : field);
    }
  };

  const selectOption = (value) => {
    if (closing.current) return;
    if (isDate) {
      setEditingDate(null);
      updateDraft('period', value);
    } else {
      setFilters((previous) => ({ ...previous, [menu]: value }));
      close();
    }
  };

  return (
    <View className="mb-3">
      <View className="flex-row gap-2">
        <Dropdown label="Booking type" value={optionLabel(TYPE_OPTIONS, filters.type)} expanded={menu === 'type'} onPress={() => open('type')} />
        <Dropdown label="Booking status" value={optionLabel(STATUS_OPTIONS, filters.status)} expanded={menu === 'status'} onPress={() => open('status')} />
      </View>
      <View className="mt-2 min-h-11 flex-row items-center gap-1 rounded-xl border bg-[#171717]" style={{ borderColor: isDate ? LIME : '#303030' }}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${optionLabel(DATE_MODES, filters.mode)}: ${rangeLabel}`} accessibilityState={{ expanded: isDate }} onPress={() => open('date')} className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2 px-3 py-2">
          <CalendarDays size={16} color="#B6FF00" />
          <View className="min-w-0 flex-1">
            <Text className="text-xs font-semibold text-white">{rangeLabel}</Text>
            <Text className="text-[10px] text-[#A0A0A0]">{optionLabel(DATE_MODES, filters.mode)}</Text>
          </View>
          {isDate ? <ChevronUp size={14} color={LIME} /> : <ChevronDown size={14} color={MUTED} />}
        </TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Reset booking filters" onPress={() => setFilters(DEFAULT_HISTORY_FILTERS)} className="min-h-11 justify-center px-3">
          <Text className="text-xs font-semibold text-[#B6FF00]">Reset</Text>
        </TouchableOpacity>
      </View>

      {menu && (
        <Modal transparent visible onShow={onShow} onRequestClose={close} animationType="none">
          <View className="flex-1 justify-center bg-black/75 p-4">
            <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} importantForAccessibility="no" />
            <Animated.View className="mx-auto max-h-[92%] w-full max-w-[440px] rounded-2xl border border-[#303030] bg-[#171717] p-3" style={{ opacity: progress, transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }] }} accessibilityViewIsModal>
              <Text className="mb-2 text-base font-bold text-white" accessibilityRole="header">{title}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
                {menu === 'status' && (
                  <Text className="mb-2 text-xs text-[#A0A0A0]">Confirmed uses the saved booking status. Upcoming is paid and has yet to start. Completed includes paid sessions that have ended.</Text>
                )}
                {isDate && (
                  <View className="mb-2 flex-row gap-2">
                    {DATE_MODES.map(([value, label]) => (
                      <TouchableOpacity key={value} accessibilityRole="button" accessibilityState={{ selected: draft.mode === value }} onPress={() => updateDraft('mode', value)} className={`min-h-11 flex-1 items-center justify-center rounded-lg px-2 py-2 ${draft.mode === value ? 'bg-[#B6FF00]' : 'bg-[#222222]'}`}>
                        <Text className={`text-center text-xs font-bold ${draft.mode === value ? 'text-black' : 'text-white'}`}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
                {isDate ? (
                  <View className="gap-2">
                    {DATE_PRESET_ROWS.map((row) => (
                      <View key={row[0][0]} className="flex-row gap-2">
                        {row.map(([value, label]) => (
                          <FilterOption key={value} grid label={label} icon={DATE_ICONS[value]} color={selected === value ? LIME : MUTED} selected={selected === value} onPress={() => selectOption(value)} />
                        ))}
                      </View>
                    ))}
                    <View className="flex-row">
                      <FilterOption grid label={optionLabel(DATE_OPTIONS, 'custom')} icon={DATE_ICONS.custom} color={custom ? LIME : MUTED} selected={custom} onPress={() => selectOption('custom')} />
                    </View>
                  </View>
                ) : (
                  <View className="gap-1">
                    {options.map(([value, label]) => {
                      const [Icon, color] = (menu === 'type' ? TYPE_STYLES : STATUS_STYLES)[value];
                      return <FilterOption key={value} label={label} icon={Icon} color={color} selected={selected === value} onPress={() => selectOption(value)} />;
                    })}
                  </View>
                )}
                {custom && (
                  <View className="mt-2">
                    <View className="flex-row gap-2">
                      {['from', 'to'].map((field) => {
                        const label = field === 'from' ? 'From' : 'To';
                        return Platform.OS === 'web' ? (
                          <TextInput key={field} accessibilityLabel={label} value={draft[field]} placeholder={`${label} (YYYY-MM-DD)`} placeholderTextColor="#A0A0A0" onChangeText={(value) => updateDraft(field, value)} className="min-w-0 flex-1 rounded-lg border border-[#303030] p-2 text-xs text-white" />
                        ) : (
                          <TouchableOpacity key={field} accessibilityRole="button" accessibilityLabel={`${label}: ${dateLabel(draft[field])}`} onPress={() => openDate(field)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#303030] p-2">
                            <Text className="text-[11px] text-[#A0A0A0]">{label}</Text>
                            <Text className="text-xs font-semibold text-white">{dateLabel(draft[field])}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {Platform.OS === 'ios' && editingDate && (
                      <DateTimePicker value={pickerDate(draft[editingDate] || bookingDateKey(now))} timeZoneName={BOOKING_TIME_ZONE} mode="date" display="spinner" themeVariant="dark" onValueChange={(_, date) => updateDraft(editingDate, bookingDateKey(date))} />
                    )}
                    {!rangeValid && (
                      <Text accessibilityLiveRegion="polite" className={`mt-2 text-xs ${hasBothDates ? 'text-[#F87171]' : 'text-[#A0A0A0]'}`}>
                        {hasBothDates ? 'Enter a valid range with From on or before To.' : 'Choose both dates to apply the range.'}
                      </Text>
                    )}
                  </View>
                )}
              </ScrollView>
              <View className="mt-2 flex-row justify-end gap-2">
                <TouchableOpacity accessibilityRole="button" onPress={close} className="min-h-11 justify-center px-3">
                  <Text className="text-sm text-white">Cancel</Text>
                </TouchableOpacity>
                {isDate && (
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: custom && !rangeValid }} disabled={custom && !rangeValid} onPress={() => { setFilters(draft); close(); }} className={`min-h-11 justify-center rounded-lg px-4 ${custom && !rangeValid ? 'bg-[#555555]' : 'bg-[#B6FF00]'}`}>
                    <Text className="text-sm font-bold text-black">Apply</Text>
                  </TouchableOpacity>
                )}
              </View>
            </Animated.View>
          </View>
        </Modal>
      )}
    </View>
  );
}
