import React, { useState } from 'react';
import { FlatList, RefreshControl, TouchableOpacity, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import Text from '../components/AppText';
import { BookingAvatar, formatShare, GroupHoldCountdown, GroupScreen, groupScrollStyle, InvitationNotice, invitationDuration } from '../components/GroupInvitationUI';
import { formatHistoryDate, formatHistoryTime, formatSessionRange } from '../../utils/bookingHistory';
import { invitationStatus, isPendingInvitation } from '../../utils/groupInvitations';
import useGroupInvitations from '../../viewmodels/useGroupInvitations';

export default function GroupInvitationsListScreen({ navigation }) {
  const { invitations, now, offset, loading, error, refresh } = useGroupInvitations();
  const [refreshing, setRefreshing] = useState(false);
  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };

  return (
    <GroupScreen title="Group Invitations" navigation={navigation}>
      <FlatList
        style={groupScrollStyle}
        data={invitations}
        keyExtractor={(item) => item.invitation_id}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor="#B6FF00" colors={['#B6FF00']} />}
        ListHeaderComponent={error && invitations.length > 0 ? <InvitationNotice error={error} onRetry={refresh} /> : null}
        ListEmptyComponent={<InvitationNotice loading={loading} error={error} onRetry={refresh} text="No group booking requests yet." />}
        renderItem={({ item }) => {
          const pending = isPendingInvitation(item, now);
          const mayOpen = !['CONFIRMED', 'COMPLETED'].includes(item.booking_status)
            || ['ACCEPTED', 'PAID'].includes(item.invitation_status);
          return (
            <TouchableOpacity accessibilityRole={mayOpen ? 'button' : undefined} disabled={!mayOpen} onPress={() => navigation.navigate('GroupInvitationDetails',
              item.is_organizer ? { bookingId: item.booking_id } : { invitationId: item.invitation_id })}
              className="mb-2 gap-2 rounded-2xl border border-[#303030] bg-[#171717] p-4">
              <View className="flex-row items-center gap-3">
                <BookingAvatar name={item.organizer_name} uri={item.organizer_picture_url} />
                <View className="min-w-0 flex-1">
                  <Text className="text-sm font-bold text-white">{item.organizer_name}</Text>
                  <Text className="text-xs text-[#A0A0A0]">{item.pod_name}</Text>
                </View>
                <Text className={pending ? 'text-xs font-bold text-[#B6FF00]' : 'text-xs font-semibold text-[#A0A0A0]'}>{invitationStatus(item, now)}</Text>
                {mayOpen && <ChevronRight size={16} color="#A0A0A0" />}
              </View>
              <Text className="text-xs text-white">{formatHistoryDate(item.start_time, true)} · {formatSessionRange(item.start_time, item.end_time)}</Text>
              <Text className="text-xs text-[#A0A0A0]">{invitationDuration(item.start_time, item.end_time)} · {item.participant_count} participants</Text>
              <Text className="text-sm font-bold text-[#B6FF00]">Your share {formatShare(item.split_amount)}</Text>
              <Text className="text-xs text-[#A0A0A0]">{item.group_round === 2 ? 'Booking Review' : 'Group Invitation'}</Text>
              {item.booking_status === 'PENDING' && (pending || item.invitation_status === 'ACCEPTED') && (
                <GroupHoldCountdown expiresAt={item.group_deadline || item.hold_expires_at} offset={offset} />
              )}
              {pending && <Text className="text-xs text-[#A0A0A0]">Respond by {formatHistoryDate(item.group_deadline || item.hold_expires_at)} · {formatHistoryTime(item.group_deadline || item.hold_expires_at)}</Text>}
            </TouchableOpacity>
          );
        }}
      />
    </GroupScreen>
  );
}
