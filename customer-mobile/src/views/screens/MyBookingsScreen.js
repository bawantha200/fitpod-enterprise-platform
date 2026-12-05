import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, CalendarDays, ChevronRight, Search, Ticket } from 'lucide-react-native';
import Text from '../components/AppText';
import apiClient from '../../services/api/apiClient';

const GREEN = '#B6FF00';
const TZ = 'Asia/Colombo';
const FILTERS = ['All', 'Upcoming', 'Completed', 'Cancelled', 'Pending / Unpaid'];
const TYPE_FILTERS = ['All', 'Individual', 'Group'];

const formatDate = (value, options = {}) => new Intl.DateTimeFormat('en-LK', {
  timeZone: TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  ...options,
}).format(new Date(value));

const formatTime = (value) => new Intl.DateTimeFormat('en-LK', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
}).format(new Date(value));

const getBookingType = (type) => type === 'SHARED' ? 'Group' : type === 'SOLO' ? 'Individual' : type || '—';

const getBookingDisplayStatus = (booking, now = Date.now()) => {
  if (booking.status === 'COMPLETED' && booking.payment_status !== 'COMPLETED') return 'PENDING';
  if (
    booking.payment_status === 'COMPLETED' &&
    (booking.status === 'COMPLETED' || (
      booking.status === 'CONFIRMED' && new Date(booking.end_time).getTime() <= now
    ))
  ) return 'COMPLETED';
  return booking.status;
};

const getBookingCategory = (booking, now = Date.now()) => {
  if (booking.status === 'CANCELLED') return 'Cancelled';
  const status = getBookingDisplayStatus(booking, now);
  if (status === 'EXPIRED' || status === 'PENDING') return 'Pending / Unpaid';
  if (status === 'COMPLETED') return 'Completed';
  if (status === 'CONFIRMED' && booking.payment_status === 'COMPLETED') return 'Upcoming';
  return status || booking.payment_status || '—';
};

const getStatusColor = (status) => {
  if (status === 'COMPLETED' || status === 'CONFIRMED') return GREEN;
  if (status === 'CANCELLED' || status === 'EXPIRED' || status === 'FAILED') return '#F87171';
  if (status === 'PENDING') return '#FACC15';
  return '#A0A0A0';
};

const MyBookingsScreen = ({ navigation }) => {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [now, setNow] = useState(Date.now());
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadBookings = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/bookings/my');
      const items = response.data?.data?.bookings;
      const nextBookings = Array.isArray(items) ? items : [];
      setBookings(nextBookings);
      if (nextBookings[0]?.server_now) {
        setServerClockOffsetMs(new Date(nextBookings[0].server_now).getTime() - Date.now());
      }
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load your bookings. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    loadBookings();
  }, [loadBookings]));

  const visibleBookings = useMemo(() => {
    const search = query.trim().toLowerCase();
    return [...bookings]
      .sort((a, b) => new Date(b.start_time) - new Date(a.start_time))
      .filter((booking) => {
        const matchesSearch = !search ||
          String(booking.id || '').toLowerCase().includes(search) ||
          String(booking.pod_name || '').toLowerCase().includes(search);
        const bookingNow = now + serverClockOffsetMs;
        const matchesCategory = filter === 'All' || getBookingCategory(booking, bookingNow) === filter;
        const matchesType = typeFilter === 'All' || getBookingType(booking.booking_type) === typeFilter;
        return matchesSearch && matchesCategory && matchesType;
      });
  }, [bookings, filter, now, query, serverClockOffsetMs, typeFilter]);

  const openDetails = (booking) => navigation.navigate('BookingDetails', { bookingId: booking.id });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadBookings(true)} tintColor={GREEN} colors={[GREEN]} />}
      >
        <View className="flex-row items-center justify-between pt-4">
          <TouchableOpacity className="h-10 w-10 items-center justify-center rounded-full bg-[#171717] border border-[#303030]" onPress={() => navigation.goBack()} accessibilityLabel="Go back">
            <ArrowLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <Text className="text-[26px] font-extrabold tracking-tight text-white">My Bookings</Text>
          <View className="h-10 w-10" />
        </View>

        <View className="mt-7 mb-5 flex-row items-end justify-between">
          <View>
            <Text className="text-sm text-[#A0A0A0]">Your booking history</Text>
            <Text className="mt-1 text-3xl font-extrabold text-white">{bookings.length} <Text className="text-base font-medium text-[#A0A0A0]">bookings</Text></Text>
          </View>
          <CalendarDays size={22} color={GREEN} />
        </View>

        <View className="mb-4 flex-row items-center rounded-xl border border-[#303030] bg-[#171717] px-3">
          <Search size={18} color="#A0A0A0" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search pod or booking ID"
            placeholderTextColor="#777777"
            autoCapitalize="none"
            className="h-12 flex-1 px-3 text-sm text-white"
            accessibilityLabel="Search bookings"
          />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3">
          {FILTERS.map((item) => (
            <TouchableOpacity key={item} onPress={() => setFilter(item)} className={`mr-2 rounded-full border px-3 py-2 ${filter === item ? 'border-[#B6FF00] bg-[#B6FF00]' : 'border-[#303030] bg-[#171717]'}`}>
              <Text className={`text-xs font-semibold ${filter === item ? 'text-black' : 'text-[#A0A0A0]'}`}>{item}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-5">
          {TYPE_FILTERS.map((item) => (
            <TouchableOpacity key={item} onPress={() => setTypeFilter(item)} className={`mr-2 rounded-full border px-3 py-2 ${typeFilter === item ? 'border-[#B6FF00] bg-[#B6FF00]' : 'border-[#303030] bg-[#171717]'}`}>
              <Text className={`text-xs font-semibold ${typeFilter === item ? 'text-black' : 'text-[#A0A0A0]'}`}>{item}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {loading && !refreshing ? <View className="items-center py-12"><ActivityIndicator color={GREEN} size="large" /><Text className="mt-3 text-sm text-[#A0A0A0]">Loading bookings…</Text></View> : null}

        {!loading && error ? (
          <View className="rounded-2xl border border-red-500/30 bg-[#171717] p-5">
            <Text className="text-sm text-red-300">{error}</Text>
            <TouchableOpacity onPress={() => loadBookings()} className="mt-4 self-start rounded-lg bg-[#B6FF00] px-4 py-2"><Text className="text-xs font-bold text-black">Retry</Text></TouchableOpacity>
          </View>
        ) : null}

        {!loading && !error && bookings.length === 0 ? (
          <View className="items-center rounded-2xl border border-[#303030] bg-[#171717] px-6 py-10">
            <Ticket size={26} color={GREEN} />
            <Text className="mt-4 text-base font-bold text-white">No bookings yet</Text>
            <Text className="mt-2 text-center text-xs leading-5 text-[#A0A0A0]">Your FitPod sessions will appear here once you book.</Text>
          </View>
        ) : null}

        {!loading && !error && bookings.length > 0 && visibleBookings.length === 0 ? (
          <View className="items-center rounded-2xl border border-[#303030] bg-[#171717] px-6 py-9">
            <Search size={22} color="#A0A0A0" />
            <Text className="mt-3 text-base font-bold text-white">No matching bookings</Text>
            <Text className="mt-1 text-center text-xs text-[#A0A0A0]">Try a different search or filter.</Text>
          </View>
        ) : null}

        {!loading && !error ? visibleBookings.map((booking) => {
          const duration = Math.max(0, Math.round((new Date(booking.end_time) - new Date(booking.start_time)) / 60000));
          const durationLabel = duration >= 60 ? `${duration / 60} hr${duration === 60 ? '' : 's'}` : `${duration} min`;
          const id = String(booking.id || '');
          const bookingNow = now + serverClockOffsetMs;
          const category = getBookingCategory(booking, bookingNow);
          const displayStatus = getBookingDisplayStatus(booking, bookingNow);
          return (
            <TouchableOpacity key={id} onPress={() => openDetails(booking)} activeOpacity={0.85} className="mb-3 rounded-2xl border border-[#303030] bg-[#171717] p-4">
              <View className="flex-row items-start">
                <View className="mr-3 h-10 w-10 items-center justify-center rounded-xl bg-[#B6FF00]/10"><CalendarDays size={19} color={GREEN} /></View>
                <View className="flex-1">
                  <Text className="text-base font-bold text-white">{booking.pod_name || 'FitPod'}</Text>
                  <Text className="mt-1 text-xs text-[#777777]">Booking #{id.slice(0, 8).toUpperCase()}</Text>
                </View>
                <ChevronRight size={19} color="#A0A0A0" />
              </View>
              <View className="my-3 h-px bg-[#303030]" />
              <Text className="text-sm font-semibold text-white">{formatDate(booking.start_time, { weekday: 'short' })} · {formatTime(booking.start_time)} – {formatTime(booking.end_time)}</Text>
              <View className="mt-3 flex-row flex-wrap items-center gap-2">
                {[getBookingType(booking.booking_type), durationLabel, booking.payment_status, displayStatus].map((value, index) => (
                  <View key={`${value}-${index}`} className="rounded-full border border-[#303030] bg-[#222222] px-2.5 py-1">
                    <Text className="text-[10px] font-semibold" style={{ color: index >= 2 ? getStatusColor(value) : '#A0A0A0' }}>{value}</Text>
                  </View>
                ))}
                <Text className="ml-auto text-sm font-bold text-[#B6FF00]">LKR {Number(booking.total_amount || 0).toLocaleString('en-LK')}</Text>
              </View>
              <Text className="mt-2 text-[10px] text-[#777777]">{category}</Text>
            </TouchableOpacity>
          );
        }) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

export default MyBookingsScreen;
