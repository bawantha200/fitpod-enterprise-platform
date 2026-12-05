import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, TouchableOpacity, View } from 'react-native';
import Text from '../components/AppText';
import { BookingAvatar, formatShare, GroupConfirmationReview, GroupHoldCountdown, GroupParticipants, GroupScreen, groupScrollStyle, InvitationNotice, invitationDuration } from '../components/GroupInvitationUI';
import { cancelGroupBooking, getGroupInvitationDetails, respondToGroupInvitation } from '../../services/groupBookingService';
import { formatHistoryDate, formatSessionRange } from '../../utils/bookingHistory';
import { invitationStatus } from '../../utils/groupInvitations';
import { useFocusedInvitationPolling } from '../../viewmodels/useGroupInvitations';

const GROUP_LABELS = {
  INVITING: 'Waiting for responses', READY_FOR_PAYMENT: 'Responses received · Split wallet payment unavailable', COMPLETED: 'Booking paid',
  CANCELLED: 'Group booking cancelled', EXPIRED: 'Group booking expired',
};

function InvitationDetails({ navigation, invitationId, bookingId }) {
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [responded, setResponded] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [clock, setClock] = useState({ now: Date.now(), offset: 0 });
  const locked = useRef(false);

  const load = useCallback(async (signal) => {
    if (!invitationId && !bookingId) { setError('An invitation is required.'); return; }
    try {
      const result = await getGroupInvitationDetails({ invitationId, bookingId }, signal);
      if (signal.aborted) return;
      const now = Date.now();
      const server = Date.parse(result.server_now);
      setClock({ now, offset: Number.isFinite(server) ? server - now : 0 });
      setBooking(result);
      setError('');
    } catch (requestError) {
      if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load the invitation.');
    }
  }, [invitationId, bookingId]);
  const syncClock = useCallback(() => setClock((previous) => ({ ...previous, now: Date.now() })), []);
  const refresh = useFocusedInvitationPolling(load, syncClock);
  const invitationDeadline = booking?.workflow?.invitation_expires_at || booking?.hold_expires_at;
  const expiry = Date.parse(booking?.workflow?.phase === 'REVIEW' ? booking.workflow.confirmation_expires_at : invitationDeadline);
  const beforeExpiry = expiry > clock.now + clock.offset;
  useEffect(() => {
    if (!beforeExpiry) return undefined;
    const timer = setTimeout(syncClock, Math.max(1, Math.min(expiry - (Date.now() + clock.offset), 2147483647)));
    return () => clearTimeout(timer);
  }, [beforeExpiry, clock, expiry, syncClock]);

  const actionable = Boolean(booking?.viewer?.actionable && !booking.viewer.isOrganizer && beforeExpiry && !responded && !error);
  const groupState = booking?.status === 'PENDING' && !beforeExpiry ? 'EXPIRED' : booking?.groupState;
  const canCancel = Boolean(booking?.viewer?.isOrganizer && booking.status === 'PENDING'
    && booking.payment_status === 'PENDING' && !booking.payhere_order_id && beforeExpiry && !error);
  const viewerStatus = booking?.viewer?.invitationStatus && invitationStatus({
    invitation_status: responded || booking.viewer.invitationStatus,
    booking_status: responded === 'DECLINED' ? 'CANCELLED' : booking.status,
    hold_expires_at: booking.hold_expires_at,
  }, clock.now + clock.offset);

  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };

  const respond = async (response) => {
    if (locked.current || !actionable || expiry <= Date.now() + clock.offset) return;
    locked.current = true;
    setSubmitting(true);
    setActionError('');
    try {
      await respondToGroupInvitation(booking.id, response);
      setResponded(response);
      if (navigation.canGoBack()) navigation.goBack();
    } catch (requestError) {
      setActionError(requestError.response?.data?.message || 'Could not respond to this invitation.');
    } finally {
      locked.current = false;
      setSubmitting(false);
      await refresh(true);
    }
  };

  const confirmDecline = () => Alert.alert('Reject invitation?', 'Rejecting this existing invitation cancels the unpaid group reservation.', [
    { text: 'Keep invitation', style: 'cancel' },
    { text: 'Reject', style: 'destructive', onPress: () => respond('DECLINED') },
  ]);

  const confirmCancellation = () => Alert.alert('Cancel group booking?', 'This releases the reserved time and closes outstanding invitations.', [
    { text: 'Keep booking', style: 'cancel' },
    { text: 'Cancel Group Booking', style: 'destructive', onPress: async () => {
      if (locked.current || !canCancel || expiry <= Date.now() + clock.offset) return;
      locked.current = true;
      setSubmitting(true);
      setActionError('');
      try {
        await cancelGroupBooking(booking.id);
        navigation.popTo('MyBookings');
      } catch (requestError) {
        setActionError(requestError.response?.data?.message || 'Could not cancel the group booking.');
        await refresh(true);
      } finally {
        locked.current = false;
        setSubmitting(false);
      }
    } },
  ]);

  return (
    <GroupScreen title="Group Booking" navigation={navigation}>
      <ScrollView style={groupScrollStyle} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor="#B6FF00" colors={['#B6FF00']} />}>
        {error || !booking ? <InvitationNotice loading={!error} error={error} onRetry={refresh} /> : (
          <>
            <View className="mb-3 gap-2 rounded-2xl border border-[#303030] bg-[#171717] p-4">
              <View className="flex-row items-center gap-3">
                <BookingAvatar name={booking.organizer_name} uri={booking.organizer_picture_url} />
                <View className="min-w-0 flex-1">
                  <Text className="text-xs text-[#A0A0A0]">Organizer</Text>
                  <Text className="text-base font-bold text-white">{booking.organizer_name}</Text>
                </View>
              </View>
              <Text className="text-sm font-bold text-white">{booking.pod_name}</Text>
              <Text className="text-xs text-[#A0A0A0]">{booking.pod_location || 'Location unavailable'}</Text>
              <Text className="text-sm text-white">{formatHistoryDate(booking.start_time, true)} · {formatSessionRange(booking.start_time, booking.end_time)}</Text>
              <Text className="text-xs text-[#A0A0A0]">{invitationDuration(booking.start_time, booking.end_time)} · {booking.participants.length} participants</Text>
              <Text className="text-xs font-semibold text-[#B6FF00]">{GROUP_LABELS[groupState] || groupState}</Text>
              {viewerStatus && <Text className="text-xs text-white">Your invitation · {viewerStatus}</Text>}
              <Text className="text-xs text-[#A0A0A0]">Booking {booking.status} · Payment {booking.payment_status}</Text>
              {booking.status === 'PENDING' && booking.workflow?.phase !== 'REVIEW' && beforeExpiry && (
                <GroupHoldCountdown expiresAt={invitationDeadline} offset={clock.offset} />
              )}
              {!!booking.workflow?.cancellation_reason && <Text className="text-xs text-[#F87171]">{booking.workflow.cancellation_reason}</Text>}
            </View>

            <GroupConfirmationReview booking={booking} offset={clock.offset} />
            <GroupParticipants booking={booking} />

            <View className="gap-1 rounded-2xl border border-[#303030] bg-[#171717] p-4">
              <Text className="text-base font-bold text-[#B6FF00]">Estimated share {formatShare(booking.viewer.splitAmount)}</Text>
              <Text className="text-xs text-[#A0A0A0]">Booking total {formatShare(booking.total_amount)}</Text>
              <Text className="text-xs text-[#A0A0A0]">Automatic Wallet Payment is unavailable. Responding does not authorize or deduct a wallet charge.</Text>
            </View>
          </>
        )}
        {actionError ? <Text accessibilityLiveRegion="polite" className="mt-3 text-sm text-[#F87171]">{actionError}</Text> : null}
      </ScrollView>
      {(actionable || canCancel) && (
        <View className="gap-2 border-t border-[#303030] px-5 pb-2 pt-3">
          {actionable && (
          <TouchableOpacity accessibilityRole="button" disabled={submitting} onPress={() => respond('ACCEPTED')}
            className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl bg-[#B6FF00] px-3">
            {submitting && <ActivityIndicator color="#000000" />}
            <Text className="text-sm font-bold text-black">{submitting ? 'Saving response…' : 'Accept Invitation'}</Text>
          </TouchableOpacity>
          )}
          {actionable && (
            <TouchableOpacity accessibilityRole="button" disabled={submitting} onPress={confirmDecline}
              className="min-h-12 items-center justify-center rounded-xl border border-[#F87171] px-3">
              <Text className="text-sm font-bold text-[#F87171]">Reject Invitation</Text>
            </TouchableOpacity>
          )}
          {canCancel && (
            <TouchableOpacity accessibilityRole="button" disabled={submitting} onPress={confirmCancellation}
              className="min-h-12 items-center justify-center rounded-xl border border-[#F87171] px-3">
              <Text className="text-sm font-bold text-[#F87171]">{submitting ? 'Cancelling…' : 'Cancel Group Booking'}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </GroupScreen>
  );
}

export default function GroupInvitationDetailsScreen({ navigation, route }) {
  const { invitationId, bookingId } = route.params || {};
  return <InvitationDetails key={invitationId || bookingId || 'missing'} {...{ navigation, invitationId, bookingId }} />;
}
