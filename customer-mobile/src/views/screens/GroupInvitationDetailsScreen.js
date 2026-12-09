import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, RefreshControl, ScrollView, TouchableOpacity, View } from 'react-native';
import Text from '../components/AppText';
import { BookingAvatar, formatShare, GroupBookingReview, GroupHoldCountdown, GroupParticipants, GroupScreen, groupScrollStyle, InvitationNotice, invitationDuration } from '../components/GroupInvitationUI';
import { cancelGroupBooking, cancelGroupInvitation, getGroupInvitationDetails, respondToGroupInvitation } from '../../services/groupBookingService';
import { formatHistoryDate, formatSessionRange } from '../../utils/bookingHistory';
import { invitationStatus } from '../../utils/groupInvitations';
import { useFocusedInvitationPolling } from '../../viewmodels/useGroupInvitations';

const GROUP_LABELS = {
  INVITING: 'Awaiting Responses', READY_FOR_PAYMENT: 'Responses received · Split wallet payment unavailable', COMPLETED: 'Booking paid',
  PROCESSING: 'Settling wallet payments',
  CANCELLED: 'Group booking cancelled', EXPIRED: 'Group booking expired',
};

function confirmAction(title, message, cancelText, action) {
  if (Platform.OS === 'web') {
    if (globalThis.confirm(`${title}\n\n${message}`)) return action.onPress();
    return;
  }
  Alert.alert(title, message, [{ text: cancelText, style: 'cancel' }, action]);
}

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
  const workflow = booking?.workflow;
  const twoRounds = workflow?.protocol_version === 2;
  const round = twoRounds ? workflow.round_number : 1;
  const deadline = booking?.viewer?.deadline || (round === 2 || workflow?.phase === 'REVIEW' ? workflow.confirmation_expires_at : invitationDeadline);
  const expiry = Date.parse(deadline);
  const beforeExpiry = expiry > clock.now + clock.offset;
  useEffect(() => {
    if (!beforeExpiry) return undefined;
    const current = clock.now + clock.offset;
    const reviewOpens = Date.parse(invitationDeadline);
    const boundary = twoRounds && workflow.phase === 'REVIEW' && current < reviewOpens ? reviewOpens : expiry;
    const timer = setTimeout(() => { syncClock(); void refresh(true); }, Math.max(1, Math.min(boundary - (Date.now() + clock.offset), 2147483647)));
    return () => clearTimeout(timer);
  }, [beforeExpiry, clock, expiry, invitationDeadline, refresh, syncClock, twoRounds, workflow?.phase]);

  const response = responded?.round === round ? responded.response : null;
  const actionable = Boolean(booking?.viewer?.actionable && (!booking.viewer.isOrganizer || (twoRounds && round === 2))
    && beforeExpiry && !response && !error);
  const canAccept = actionable && (!twoRounds || booking.viewer.walletEligible === true);
  const groupState = booking?.status === 'PENDING' && !beforeExpiry ? 'EXPIRED' : booking?.groupState;
  const canCancel = Boolean(booking?.viewer?.isOrganizer && booking.status === 'PENDING'
    && booking.payment_status === 'PENDING' && !booking.payhere_order_id && beforeExpiry && !error);
  const viewerStatus = booking?.viewer?.invitationStatus && invitationStatus({
    invitation_status: response || booking.viewer.invitationStatus,
    booking_status: booking.status,
    hold_expires_at: deadline,
  }, clock.now + clock.offset);

  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };

  const respond = async (response) => {
    if (locked.current || !actionable || (response === 'ACCEPTED' && !canAccept) || expiry <= Date.now() + clock.offset) return;
    locked.current = true;
    setSubmitting(true);
    setActionError('');
    try {
      await respondToGroupInvitation(booking.id, response, twoRounds ? {
        round, ...(response === 'ACCEPTED' && { amountCents: Math.round(Number(booking.viewer.splitAmount) * 100) }),
      } : undefined);
      setResponded({ round, response });
      if (navigation.canGoBack()) navigation.goBack();
    } catch (requestError) {
      setActionError(requestError.response?.data?.message || 'Could not respond to this invitation.');
    } finally {
      locked.current = false;
      setSubmitting(false);
      await refresh(true);
    }
  };

  const confirmDecline = () => confirmAction(round === 2 ? 'Decline booking?' : 'Decline invitation?', twoRounds && round === 1
    ? 'You will be removed from this group. The organizer will be notified.'
    : 'Rejecting this invitation cancels the unpaid group reservation.', 'Keep invitation',
    { text: round === 2 ? 'Decline Booking' : 'Decline Invitation', style: 'destructive', onPress: () => respond('DECLINED') });

  const confirmCancelInvitation = (person) => confirmAction('Cancel invitation?', `${person.name} will be removed from this group.`, 'Keep invitation',
    { text: 'Cancel Invite', style: 'destructive', onPress: async () => {
      if (locked.current || !booking.viewer.canCancelInvitations || expiry <= Date.now() + clock.offset) return;
      locked.current = true;
      setSubmitting(true);
      setActionError('');
      try { await cancelGroupInvitation(booking.id, person.invitation_id); }
      catch (requestError) { setActionError(requestError.response?.data?.message || 'Could not cancel the invitation.'); }
      finally { locked.current = false; setSubmitting(false); await refresh(true); }
    } });

  const confirmCancellation = () => confirmAction('Cancel group booking?', 'This releases the reserved time and closes outstanding invitations.', 'Keep booking',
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
    } });

  return (
    <GroupScreen title={round === 2 ? 'Booking Review' : 'Group Invitation'} navigation={navigation}>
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
              <Text className="text-xs text-[#A0A0A0]">{invitationDuration(booking.start_time, booking.end_time)}{round === 1 ? ` · ${booking.participants.length} participants` : ''}</Text>
              <Text className="text-xs font-semibold text-[#B6FF00]">{GROUP_LABELS[groupState] || groupState}</Text>
              {!!viewerStatus && <Text className="text-xs text-white">Your invitation · {viewerStatus}</Text>}
              <Text className="text-xs text-[#A0A0A0]">Booking {booking.status} · Payment {booking.payment_status}</Text>
              {booking.status === 'PENDING' && booking.workflow?.phase !== 'REVIEW' && beforeExpiry && (
                <GroupHoldCountdown expiresAt={deadline} offset={clock.offset} />
              )}
              {!!booking.workflow?.cancellation_reason && <Text className="text-xs text-[#F87171]">{booking.workflow.cancellation_reason}</Text>}
            </View>

            <GroupBookingReview booking={booking} offset={clock.offset} />
            <GroupParticipants booking={booking} submitting={submitting}
              onCancelInvitation={beforeExpiry && booking.viewer.canCancelInvitations ? confirmCancelInvitation : undefined} />

            {round === 1 && (
              <View className="gap-1 rounded-2xl border border-[#303030] bg-[#171717] p-4">
                  <Text className="text-base font-bold text-[#B6FF00]">Estimated share {formatShare(booking.viewer.splitAmount)}</Text>
                  <Text className="text-xs text-[#A0A0A0]">Booking total {formatShare(booking.total_amount)}</Text>
                <Text className="text-xs text-[#A0A0A0]">{twoRounds
                ? 'Accepting authorizes only this exact share. Wallet payment runs after every required participant accepts.'
                  : 'Automatic Wallet Payment is unavailable. Responding does not authorize or deduct a wallet charge.'}</Text>
              </View>
            )}
          </>
        )}
        {actionError ? <Text accessibilityLiveRegion="polite" className="mt-3 text-sm text-[#F87171]">{actionError}</Text> : null}
      </ScrollView>
      {(actionable || canCancel) && (
        <View className="gap-2 border-t border-[#303030] px-5 pb-2 pt-3">
          {actionable && !canAccept && (
            <Text className="text-xs text-[#F87171]">{booking.viewer.walletEligible === false
              ? 'Your wallet does not cover this share.' : 'Could not verify wallet eligibility. Refresh to try again.'}</Text>
          )}
          {actionable && (
          <TouchableOpacity accessibilityRole="button" disabled={submitting || !canAccept} onPress={() => respond('ACCEPTED')}
            className={`min-h-12 flex-row items-center justify-center gap-2 rounded-xl px-3 ${canAccept ? 'bg-[#B6FF00]' : 'bg-[#555555]'}`}>
            {submitting && <ActivityIndicator color="#000000" />}
            <Text className="text-sm font-bold text-black">{submitting ? 'Saving response…' : round === 2 ? 'Accept Updated Share' : 'Accept Invitation'}</Text>
          </TouchableOpacity>
          )}
          {actionable && (
            <TouchableOpacity accessibilityRole="button" disabled={submitting} onPress={confirmDecline}
              className="min-h-12 items-center justify-center rounded-xl border border-[#F87171] px-3">
              <Text className="text-sm font-bold text-[#F87171]">{round === 2 ? 'Decline Booking' : 'Decline Invitation'}</Text>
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
