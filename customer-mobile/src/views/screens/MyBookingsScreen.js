import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StatusBar, TouchableOpacity, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronRight, Search, Ticket, Users } from 'lucide-react-native';
import Text from '../components/AppText';
import BookingHeader from '../components/BookingHeader';
import BookingHistoryCard from '../components/BookingHistoryCard';
import BookingHistoryFilters from '../components/BookingHistoryFilters';
import BookingHistorySummary from '../components/BookingHistorySummary';
import { DEFAULT_HISTORY_FILTERS, filterHistory, historyCounts } from '../../utils/bookingHistory';
import apiClient from '../../services/api/apiClient';
import useGroupInvitations, { useFocusedInvitationPolling } from '../../viewmodels/useGroupInvitations';

const GREEN = '#B6FF00';
const keyExtractor = (booking) => booking.id;

const MyBookingsScreen = ({ navigation }) => {
  const focused = useIsFocused();
  const { invitations, pendingCount, refresh: refreshInvitations } = useGroupInvitations();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(DEFAULT_HISTORY_FILTERS);
  const [now, setNow] = useState(Date.now);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [summaryVisible, setSummaryVisible] = useState(true);
  const summaryBoundary = useRef({ bottom: 0, offset: 0, visible: true });

  const updateSummaryVisibility = useCallback(() => {
    const bounds = summaryBoundary.current;
    const visible = bounds.offset < bounds.bottom;
    if (!bounds.bottom || visible === bounds.visible) return;
    bounds.visible = visible;
    setSummaryVisible(visible);
  }, []);

  const onSummaryLayout = useCallback(({ nativeEvent: { layout } }) => {
    summaryBoundary.current.bottom = layout.y + layout.height;
    updateSummaryVisibility();
  }, [updateSummaryVisibility]);

  const onScroll = useCallback(({ nativeEvent: { contentOffset } }) => {
    summaryBoundary.current.offset = contentOffset.y;
    updateSummaryVisibility();
  }, [updateSummaryVisibility]);

  const loadBookings = useCallback(async (signal) => {
    try {
      const response = await apiClient.get('/bookings/my', { signal });
      if (signal.aborted) return;
      const items = response.data?.data?.bookings;
      const nextBookings = Array.isArray(items) ? items : [];
      const serverTime = Date.parse(nextBookings[0]?.server_now);
      const receivedAt = Date.now();
      setBookings(nextBookings);
      setServerClockOffsetMs(Number.isFinite(serverTime) ? serverTime - receivedAt : 0);
      setNow(receivedAt);
      setError('');
    } catch (requestError) {
      if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load your bookings. Please try again.');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  const refreshBookings = useFocusedInvitationPolling(loadBookings);
  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await Promise.all([refreshBookings(true), refreshInvitations(true)]); }
    finally { setRefreshing(false); }
  };

  const bookingNow = now + serverClockOffsetMs;
  const counts = useMemo(() => historyCounts(bookings, bookingNow), [bookings, bookingNow]);
  const matches = useMemo(() => filterHistory(bookings, filters, bookingNow), [bookings, filters, bookingNow]);
  const visibleBookings = !loading && !error ? matches : [];
  const openDetails = useCallback((bookingId) => navigation.navigate('BookingDetails', { bookingId }), [navigation]);
  const openInvitations = () => navigation.navigate('GroupInvitations');
  const renderBooking = useCallback(({ item }) => <BookingHistoryCard booking={item} onOpen={openDetails} offset={serverClockOffsetMs} />, [openDetails, serverClockOffsetMs]);

  let emptyState;
  if (loading) {
    emptyState = (
      <View className="items-center py-12">
        <ActivityIndicator color={GREEN} size="large" />
        <Text className="mt-3 text-sm text-[#A0A0A0]">Loading bookings?</Text>
      </View>
    );
  } else if (error) {
    emptyState = (
      <View className="rounded-2xl border border-red-500/30 bg-[#171717] p-5">
        <Text className="text-sm text-red-300">{error}</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => refreshBookings(true)} className="mt-4 self-start rounded-lg bg-[#B6FF00] px-4 py-2">
          <Text className="text-xs font-bold text-black">Retry</Text>
        </TouchableOpacity>
      </View>
    );
  } else if (!refreshing) {
    const hasBookings = bookings.length > 0;
    const Icon = hasBookings ? Search : Ticket;
    emptyState = (
      <View className="items-center rounded-2xl border border-[#303030] bg-[#171717] px-6 py-8">
        <Icon size={24} color={hasBookings ? '#A0A0A0' : GREEN} />
        <Text className="mt-3 text-base font-bold text-white">{hasBookings ? 'No matching bookings' : 'No bookings yet'}</Text>
        <Text className="mt-1 text-center text-xs text-[#A0A0A0]">
          {hasBookings ? 'Try a different filter or reset the filters.' : 'Your FitPod sessions will appear here once you book.'}
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <BookingHeader title="My Bookings" />
      <FlatList
        data={visibleBookings}
        renderItem={renderBooking}
        keyExtractor={keyExtractor}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onScroll={onScroll}
        scrollEventThrottle={64}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={GREEN} colors={[GREEN]} />}
        ListEmptyComponent={emptyState}
        ListHeaderComponent={(
          <View>
            {pendingCount > 0 && (
              <TouchableOpacity accessibilityRole="button" onPress={openInvitations} className="mt-3 flex-row items-center gap-3 rounded-2xl border border-[#B6FF00]/50 bg-[#171717] p-3">
                <Users size={20} color={GREEN} />
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-bold text-white">Group Invitations</Text>
                  <Text className="text-xs text-[#A0A0A0]">You have {pendingCount} pending {pendingCount === 1 ? 'invitation' : 'invitations'}</Text>
                </View>
                <View className="h-8 w-8 items-center justify-center rounded-full bg-[#B6FF00] px-1">
                  <Text className="text-xs font-bold text-black" numberOfLines={1} adjustsFontSizeToFit>{pendingCount}</Text>
                </View>
                <ChevronRight size={16} color="#A0A0A0" />
              </TouchableOpacity>
            )}
            <BookingHistorySummary counts={counts} focused={focused} visible={summaryVisible} onLayout={onSummaryLayout} />
            <BookingHistoryFilters filters={filters} setFilters={setFilters} now={bookingNow} />
            {((!loading && !error) || (invitations.length > 0 && pendingCount === 0)) && (
              <View className="mb-2 flex-row flex-wrap items-center justify-between gap-x-2">
                {!loading && !error && (
                  <Text className="text-xs font-semibold text-[#A0A0A0]" accessibilityLiveRegion="polite">
                    {matches.length} matching {matches.length === 1 ? 'booking' : 'bookings'}
                  </Text>
                )}
                {invitations.length > 0 && pendingCount === 0 && (
                  <TouchableOpacity accessibilityRole="button" onPress={openInvitations} className="min-h-11 justify-center">
                    <Text className="text-xs font-semibold text-[#B6FF00]">Received invitations</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        )}
      />
    </SafeAreaView>
  );
};

export default MyBookingsScreen;
