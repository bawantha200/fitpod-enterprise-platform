import { message, useDemoPass } from '../../features/booking/useDemoPass';
import { useAuthSession } from '../../viewmodels/AuthSessionProvider';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CalendarDays, Clock3, Wallet } from 'lucide-react-native';
import Text from '../components/AppText';
import AccessPassCard from '../components/AccessPassCard';
import BookingHeader from '../components/BookingHeader';
import PaidBookingCancellation from '../components/PaidBookingCancellation';
import { formatShare, GroupBookingReview, GroupHoldCountdown, GroupParticipants, InvitationNotice } from '../components/GroupInvitationUI';
import apiClient from '../../services/api/apiClient';
import { getGroupInvitationDetails } from '../../services/groupBookingService';
import { formatDuration } from '../../utils/formatDuration';
import { useFocusedInvitationPolling } from '../../viewmodels/useGroupInvitations';

const GREEN = '#B6FF00';
const TIME_ZONE = 'Asia/Colombo';

const formatDate = (value) => value ? new Intl.DateTimeFormat('en-LK', {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
}).format(new Date(value)) : '—';

const formatTime = (value) => value ? new Intl.DateTimeFormat('en-LK', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
}).format(new Date(value)) : '—';

const formatDateTime = (value) => value ? `${formatDate(value)} · ${formatTime(value)}` : null;

const DetailRow = ({ label, value, valueColor = '#FFFFFF', selectable = false }) => (
  <View className="flex-row items-start justify-between border-b border-[#303030] py-3">
    <Text className="mr-3 text-xs text-[#A0A0A0]">{label}</Text>
    <Text selectable={selectable} className="flex-1 text-right text-xs font-semibold" style={{ color: valueColor }}>{value || '—'}</Text>
  </View>
);

const Section = ({ title, icon: Icon, children }) => (
  <View className="mb-4 rounded-2xl border border-[#303030] bg-[#171717] p-4">
    <View className="mb-2 flex-row items-center">
      <Icon size={17} color={GREEN} />
      <Text className="ml-2 text-sm font-bold text-white">{title}</Text>
    </View>
    {children}
  </View>
);

function GroupStatus({ bookingId, navigation }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async (signal) => {
    try {
      const booking = await getGroupInvitationDetails({ bookingId }, signal);
      if (signal.aborted) return;
      setSnapshot({ booking, offset: Date.parse(booking.server_now) - Date.now() || 0 });
      setError('');
    } catch (requestError) {
      if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load group progress.');
    }
  }, [bookingId]);
  const refresh = useFocusedInvitationPolling(load);
  if (!snapshot || error) return <InvitationNotice loading={!error} error={error} onRetry={refresh} />;
  const { booking, offset } = snapshot;
  return (
    <>
      <Section title="Group Booking" icon={Clock3}>
        <DetailRow label="Organizer" value={booking.organizer_name} />
        <DetailRow label="Current booking status" value={booking.is_expired ? 'EXPIRED' : booking.status} />
        <DetailRow label="Current payment status" value={booking.payment_status} />
        <DetailRow label="Payment progress" value={booking.participants.filter(p => p.status === 'PAID').length + ' of ' + booking.participants.filter(p => ['PAID','ACCEPTED','PENDING'].includes(p.status)).length + ' paid'} />
        {booking.group_paid != null && <DetailRow label="Total paid" value={formatShare(booking.group_paid)} />}
        {booking.group_remaining != null && <DetailRow label="Remaining" value={formatShare(booking.group_remaining)} />}
        <DetailRow label={booking.payment_status === 'COMPLETED' ? 'Your share' : 'Estimated share'} value={formatShare(booking.viewer.splitAmount)} />
        {booking.status === 'PENDING' && !booking.is_expired && booking.workflow?.phase !== 'REVIEW' && (
          <GroupHoldCountdown expiresAt={booking.viewer.deadline || booking.hold_expires_at} offset={offset} />
        )}
        <Text className="mt-2 text-xs text-[#A0A0A0]">{booking.workflow?.protocol_version === 2
          ? 'Payment is deducted only after everyone accepts their current share.' : 'Automatic Wallet Payment is unavailable.'}</Text>
      </Section>
      <GroupBookingReview booking={booking} offset={offset} />
      <GroupParticipants booking={booking} />
      <TouchableOpacity accessibilityRole="button" onPress={() => navigation.navigate('GroupInvitationDetails', { bookingId })}
        className="min-h-11 items-center justify-center rounded-xl border border-[#303030] bg-[#171717] px-3">
        <Text className="text-sm font-semibold text-[#B6FF00]">{booking.workflow?.round_number === 2 && booking.viewer.actionable
          ? 'Open Booking Review' : 'View group booking'}</Text>
      </TouchableOpacity>
    </>
  );
}

function InlinePass({ bookingId, ...card }) {
  const { pass, state, active, toggle, retry } = useDemoPass(bookingId, { includeHistory: false });
  return <>
    <AccessPassCard {...card} bookingId={bookingId} demoOnly
      statusLabel={state || 'CHECKING'} passStatus={state}
      passcode={active ? pass.passcode : undefined}
      passcodeVisible={Boolean(active && pass.passcode)}
      canRevealPasscode={active === true} onTogglePasscode={active ? toggle : undefined}
      unavailableMessage={state ? message(state) : 'Checking access…'} />
    {['ACCESS_FAILED', 'REFRESH'].includes(state) &&
      <TouchableOpacity accessibilityRole="button" onPress={retry} className="p-3">
        <Text className="text-center text-white">Refresh access</Text>
      </TouchableOpacity>}
  </>;
}

function BookingDetailsScreen(props) {
  const { status, user } = useAuthSession();
  if (status !== 'authenticated' || !user?.id) return null;
  return <BookingDetails key={user.id + ':' + props.route.params?.bookingId} {...props} />;
}

const BookingDetails = ({ navigation, route }) => {
  const { bookingId } = route.params || {};
  const focused = useIsFocused();
  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState);
  const [now, setNow] = useState(Date.now());
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [requestStartedAt, setRequestStartedAt] = useState(undefined);
  const refreshVersion = useRef(0);

  const loadBooking = useCallback(async () => {
    if (!bookingId) {
      setError('Booking ID is missing.');
      setLoading(false);
      return;
    }
    const version = ++refreshVersion.current;
    setLoading(true);
    setError('');
    try {
      const startedAt = performance.now();
      const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingId)}`);
      if (version !== refreshVersion.current) return;
      const details = response.data?.data || null;
      setBooking(details && { ...details, access_passcode: null });
      setRequestStartedAt(startedAt);
      if (details?.server_now) {
        const receivedAt = Date.now();
        setNow(receivedAt);
        setServerClockOffsetMs(new Date(details.server_now).getTime() - receivedAt);
      }
      if (!response.data?.data) setError('Booking details are unavailable.');
    } catch (requestError) {
      if (version !== refreshVersion.current) return;
      setBooking((current) => current && { ...current, paid_cancellation: null });
      setError(requestError.response?.status === 404
        ? 'This booking could not be found.'
        : requestError.response?.data?.message || 'Could not load booking details. Please try again.');
    } finally {
      if (version === refreshVersion.current) setLoading(false);
    }
  }, [bookingId]);

  useFocusEffect(useCallback(() => {
    setForeground(AppState.currentState);
    if (AppState.currentState === 'active') loadBooking();
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state);
      if (state === 'active') loadBooking();
      else { refreshVersion.current += 1; setLoading(true); }
    });
    return () => { refreshVersion.current += 1; subscription.remove(); };
  }, [loadBooking]));

  const cancelPaidBooking = useCallback(async () => {
    const response = await apiClient.post(`/bookings/${encodeURIComponent(bookingId)}/cancel-paid`);
    const cancelled = response.data?.data;
    if (cancelled?.status !== 'CANCELLED' || cancelled.booking_id !== bookingId
      || !((cancelled.refund_processing === 'CREDITED' && cancelled.refund?.destination === 'FITPOD_WALLET')
        || (cancelled.refund?.destination === 'ORIGINAL_PAYMENT_METHOD'
          && cancelled.refund_processing === cancelled.refund.status
          && ['REFUND_REQUESTED', 'REFUND_PENDING', 'REFUND_PROCESSING', 'REFUND_PROCESSED', 'REFUND_FAILED'].includes(cancelled.refund.status)))
      || !cancelled.refund?.id || !cancelled.refund?.amount) {
      throw new Error('Invalid cancellation response.');
    }
    refreshVersion.current += 1;
    setBooking((current) => current?.id === bookingId ? {
      ...current,
      status: cancelled.status,
      payment_status: cancelled.payment_status,
      cancelled_at: cancelled.cancelled_at,
      access_passcode: null,
      access_passcode_status: 'REVOKED',
      paid_cancellation: null,
      paid_refund: cancelled.refund,
    } : current);
    await loadBooking();
  }, [bookingId, loadBooking]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const durationMinutes = booking
    ? Math.max(0, Math.round((new Date(booking.end_time) - new Date(booking.start_time)) / 60000))
    : 0;
  const duration = booking?.booking_type === 'SHARED' ? formatDuration(durationMinutes) : durationMinutes >= 60
    ? `${durationMinutes / 60} hour${durationMinutes === 60 ? '' : 's'}`
    : `${durationMinutes} minutes`;
  const bookingType = booking?.booking_type === 'SOLO'
    ? 'Individual'
    : booking?.booking_type === 'SHARED'
      ? 'Group'
      : booking?.booking_type || '—';
  const bookingDisplayStatus = booking?.status === 'COMPLETED' && booking?.payment_status !== 'COMPLETED'
    ? 'PENDING'
    : booking?.payment_status === 'COMPLETED' && (
      booking?.status === 'COMPLETED' || (
        booking?.status === 'CONFIRMED'
        && new Date(booking.end_time).getTime() <= now + serverClockOffsetMs
      )
    )
      ? 'COMPLETED'
      : booking?.status;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#000000' }} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <BookingHeader title="Booking Details" />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 52 }}
      >
        {loading && !booking ? <View className="items-center py-16"><ActivityIndicator size="large" color={GREEN} /><Text className="mt-3 text-sm text-[#A0A0A0]">Loading details…</Text></View> : null}

        {!loading && error && !booking ? (
          <View className="mt-8 rounded-2xl border border-red-500/30 bg-[#171717] p-5">
            <Text className="text-sm text-red-300">{error}</Text>
            <TouchableOpacity onPress={loadBooking} className="mt-4 self-start rounded-lg bg-[#B6FF00] px-4 py-2"><Text className="text-xs font-bold text-black">Retry</Text></TouchableOpacity>
          </View>
        ) : null}

        {booking?.id === bookingId && booking ? (
          <>
            <View className="mt-1 mb-4">
              {focused && foreground === 'active' && !loading && !error && <InlinePass
                key={booking.status}
                podName={booking.pod_name || 'FitPod Private Fitness Pod'}
                guestName="FitPod member"
                bookingId={booking.id}
                validOn={booking.start_time ? formatDate(booking.start_time) : '—'}
                accessTime={booking.start_time && booking.end_time
                  ? `${formatTime(booking.start_time)} – ${formatTime(booking.end_time)}`
                  : '—'}
                duration={duration}
                validFrom={booking.passcode_valid_from ? formatDateTime(booking.passcode_valid_from) : null}
                validUntil={booking.passcode_valid_until ? formatDateTime(booking.passcode_valid_until) : null}
                showQrPlaceholder={false}
              />}
              <TouchableOpacity accessibilityRole="button" className="mt-3 rounded-2xl bg-[#B6FF00] p-4"
                onPress={() => navigation.navigate('AccessPass', { bookingId: booking.id })}>
                <Text className="text-center font-bold text-black">Open demo access & history</Text>
              </TouchableOpacity>
            </View>

            <Section title="Booking Information" icon={CalendarDays}>
              <DetailRow label="Booking ID" value={booking.id} selectable />
              <DetailRow label="Pod" value={booking.pod_name} />
              <DetailRow label="Booking type" value={bookingType} />
              <DetailRow label="Booking status" value={bookingDisplayStatus} valueColor={bookingDisplayStatus === 'CANCELLED' || bookingDisplayStatus === 'EXPIRED' ? '#F87171' : GREEN} />
              {bookingDisplayStatus === 'CANCELLED' && booking.cancelled_at && (
                <DetailRow label="Cancelled at" value={formatDateTime(booking.cancelled_at)} />
              )}
              <DetailRow label="Created At" value={formatDateTime(booking.created_at)} />
              <DetailRow label="Booking date" value={formatDate(booking.start_time)} />
              <DetailRow label="Start time" value={formatTime(booking.start_time)} />
              <DetailRow label="End time" value={formatTime(booking.end_time)} />
              <DetailRow label="Duration" value={duration} />
            </Section>

            <Section title="Payment Information" icon={Clock3}>
              {booking.payment_method ? <DetailRow label="Payment method" value={booking.payment_method} /> : null}
              <DetailRow label="Payment status" value={booking.payment_status === 'COMPLETED' ? 'Paid' : booking.payment_status} />
              <DetailRow label="Total amount" value={booking.total_amount == null ? "Unavailable" : `LKR ${Number(booking.total_amount).toLocaleString('en-LK')}`} valueColor={GREEN} />
              {booking.booking_type === 'SHARED' && booking.viewer_share != null && (
                <DetailRow label="Your share" value={formatShare(booking.viewer_share)} />
              )}
              {booking.booking_type === 'SHARED' && booking.viewer_payment_status && (
                <DetailRow label="Your payment" value={booking.viewer_payment_status === 'SUCCESS' ? 'Paid' : booking.viewer_payment_status} />
              )}
              {booking.payment_date ? <DetailRow label="Payment date" value={formatDateTime(booking.payment_date)} /> : null}
              {booking.transaction_id ? <DetailRow label="Reference ID" value={booking.transaction_id} selectable /> : null}
            {booking.viewer_payment_status === 'SUCCESS' && booking.payment_status === 'COMPLETED' &&
              <TouchableOpacity className="py-4" onPress={() => navigation.navigate('BookingReceipt', { bookingId: booking.id })}>
                <Text className="text-center font-bold text-[#B6FF00]">View payment receipt</Text>
              </TouchableOpacity>}
            </Section>
            {booking.paid_refund?.destination === 'ORIGINAL_PAYMENT_METHOD' && (
              <Section title="Card refund" icon={Wallet}>
                <DetailRow label="Refund status" value={booking.paid_refund.status?.replaceAll('_', ' ')} />
                <DetailRow label="Refund amount" value={`LKR ${Number(booking.paid_refund.amount).toFixed(2)}`} />
                <DetailRow label="Refund destination" value="Original payment method" />
              </Section>
            )}
            {booking.paid_refund?.destination === 'FITPOD_WALLET' && (
              <Section title="Refund completed" icon={Wallet}>
                <DetailRow label="Refund status" value="Credited to FitPod Wallet" valueColor={GREEN} />
                <DetailRow label="Refund amount" value={`${booking.paid_refund.currency} ${Number(booking.paid_refund.amount).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} valueColor={GREEN} />
                <DetailRow label="Refund destination" value="FitPod Wallet" />
                <DetailRow label="Credited at" value={formatDateTime(booking.paid_refund.credited_at)} />
                <DetailRow label="Refund reference" value={booking.paid_refund.id} selectable />
                <Text className="mt-3 text-xs leading-5 text-[#A0A0A0]">
                  Steps completed: booking cancelled, access pass revoked, and refund added to the original payer's Wallet. Check Wallet transaction history for this credit.
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => navigation.navigate('Wallet')}
                  className="mt-3 min-h-11 items-center justify-center rounded-xl border border-[#B6FF00] px-3"
                >
                  <Text className="text-sm font-semibold text-[#B6FF00]">Open Wallet</Text>
                </TouchableOpacity>
              </Section>
            )}
            {booking.is_organizer && booking.status === 'CONFIRMED' && booking.payment_status === 'COMPLETED' && (
              <PaidBookingCancellation key={booking.id} preview={booking.paid_cancellation} requestStartedAt={requestStartedAt}
                refreshing={loading} focused={focused} bookingType={bookingType} bookingDate={formatDate(booking.start_time)}
                sessionTime={`${formatTime(booking.start_time)} – ${formatTime(booking.end_time)}`} totalAmount={booking.total_amount}
                onCancel={cancelPaidBooking} onRefresh={loadBooking} />
            )}
            {booking.booking_type === 'SHARED' && (
              <GroupStatus key={'group:' + booking.id} bookingId={booking.id} navigation={navigation} />
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
};

export default BookingDetailsScreen;
