import React, { useCallback, useState } from 'react';
import { ActivityIndicator, AppState, Image, StatusBar, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import BookingHeader from './BookingHeader';
import Text from './AppText';
import { formatDuration } from '../../utils/formatDuration';
import { remainingGroupHold } from '../../utils/groupInvitations';

export const formatShare = (amount) => amount == null ? 'Unavailable' : `LKR ${Number(amount).toLocaleString('en-LK', { maximumFractionDigits: 2 })}`;
export const invitationDuration = (start, end) => formatDuration(Math.round((Date.parse(end) - Date.parse(start)) / 60000));

export const groupScrollStyle = { flex: 1, backgroundColor: '#000000' };

export function GroupHoldCountdown({ expiresAt, offset = 0 }) {
  const [now, setNow] = useState(Date.now);
  useFocusEffect(useCallback(() => {
    let timer;
    const update = () => setNow(Date.now());
    const sync = (state) => {
      clearInterval(timer);
      if (state === 'active') {
        update();
        timer = setInterval(() => {
          update();
          if (!remainingGroupHold(expiresAt, Date.now() + offset)) clearInterval(timer);
        }, 1000);
      }
    };
    const subscription = AppState.addEventListener('change', sync);
    sync(AppState.currentState || 'active');
    return () => { subscription.remove(); clearInterval(timer); };
  }, [expiresAt, offset]));
  const remaining = remainingGroupHold(expiresAt, now + offset);
  return remaining ? <Text className="text-xs font-semibold text-[#FB923C]">Shared hold remaining {remaining}</Text> : null;
}

export function GroupParticipants({ booking }) {
  const terms = new Map(booking.workflow?.participants?.map((person) => [person.id, person]));
  return (
    <View className="mb-3 gap-3 rounded-2xl border border-[#303030] bg-[#171717] p-4">
      <Text className="text-sm font-bold text-white">Participants</Text>
      {booking.participants.map((person) => {
        const organizer = person.customer_id === booking.customer_id;
        const details = terms.get(person.invitation_id);
        const status = { ACCEPTED: 'Accepted', PENDING: 'Pending', PAID: 'Paid', DECLINED: 'Rejected', EXPIRED: 'Expired' };
        const color = ['ACCEPTED', 'PAID'].includes(person.status) ? '#4ADE80' : person.status === 'PENDING' ? '#FB923C' : '#F87171';
        return (
          <View key={person.customer_id} className="flex-row items-start gap-3">
            <BookingAvatar name={person.name} />
            <View className="min-w-0 flex-1">
              <Text className="text-sm text-white">{person.name}{organizer ? ' (Organizer)' : ''}</Text>
              <Text className="text-xs" style={{ color }}>{details?.removed_reason === 'ORGANIZER_CANCELLED' ? 'Invitation cancelled' : status[person.status] || person.status}</Text>
              <Text className="text-xs text-[#A0A0A0]">{person.status === 'PAID' ? 'Wallet payment recorded' : booking.payment_status === 'COMPLETED' ? 'Individual payment unverified' : 'No individual payment recorded'}</Text>
            </View>
            <Text className="text-xs text-[#A0A0A0]">{formatShare(person.split_amount)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function GroupConfirmationReview({ booking, offset }) {
  const workflow = booking.workflow;
  if (workflow?.phase !== 'REVIEW' || booking.status !== 'PENDING') return null;
  const viewer = booking.participants.find((person) => person.customer_id === booking.viewer.customerId);
  const terms = workflow.participants || [];
  const prior = terms.find((person) => person.id === viewer?.invitation_id);
  const remaining = terms.filter((person) => person.status === 'ACCEPTED').length;
  return (
    <View className="mb-3 gap-2 rounded-2xl border border-[#303030] bg-[#171717] p-4">
      <Text className="text-sm font-bold text-[#FB923C]">Confirmation Required</Text>
      <Text className="text-xs text-[#A0A0A0]">The participant list changed. Review the updated shares before confirming.</Text>
      <GroupHoldCountdown expiresAt={workflow.confirmation_expires_at} offset={offset} />
      <Text className="text-xs text-white">Participants {terms.length} → {remaining}</Text>
      <Text className="text-xs text-white">Booking total {formatShare(workflow.original_total)} → {formatShare(booking.total_amount)}</Text>
      <Text className="text-xs text-white">Your share {formatShare(prior?.original_share)} → {formatShare(viewer?.split_amount)}</Text>
      <Text className="text-xs text-[#A0A0A0]">Automatic Wallet Payment is unavailable.</Text>
      {booking.viewer.isOrganizer && <TouchableOpacity disabled accessibilityRole="button" accessibilityState={{ disabled: true }}
        className="min-h-11 items-center justify-center rounded-lg bg-[#555555] px-3">
        <Text className="text-xs font-semibold text-white">Continue with Remaining Participants</Text>
      </TouchableOpacity>}
    </View>
  );
}

export function GroupScreen({ title, navigation, onBack, children }) {
  return (
    <SafeAreaView style={groupScrollStyle} edges={['top', 'left', 'right']}>
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <BookingHeader title={title} />
      {(onBack || navigation.canGoBack()) && (
        <TouchableOpacity onPress={onBack || navigation.goBack} accessibilityRole="button" accessibilityLabel="Go back" className="ml-4 h-11 flex-row items-center gap-1 self-start px-1">
          <ChevronLeft size={20} color="#B6FF00" /><Text className="text-sm font-semibold text-[#B6FF00]">Back</Text>
        </TouchableOpacity>
      )}
      {children}
    </SafeAreaView>
  );
}

export function BookingAvatar({ name, uri }) {
  const [failed, setFailed] = useState(false);
  const initials = String(name || '').trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
  return (
    <View className="h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#303030] bg-[#222222]">
      {uri && !failed ? <Image source={{ uri }} onError={() => setFailed(true)} className="h-full w-full" />
        : <Text className="text-xs font-bold text-[#B6FF00]">{initials || '—'}</Text>}
    </View>
  );
}

export function InvitationNotice({ loading, error, text, onRetry }) {
  return (
    <View className="items-center rounded-2xl border border-[#303030] bg-[#171717] p-5">
      {loading ? <ActivityIndicator color="#B6FF00" accessibilityLabel="Loading invitations" />
        : <Text className={`text-center text-sm ${error ? 'text-[#F87171]' : 'text-[#A0A0A0]'}`}>{error || text}</Text>}
      {error && onRetry && (
        <TouchableOpacity onPress={onRetry} accessibilityRole="button" className="mt-2 min-h-11 justify-center px-3">
          <Text className="font-bold text-[#B6FF00]">Retry</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
