import { navigateBookingTab } from '../../navigation/bookingRoutes';
import React, { useCallback } from 'react';
import { BackHandler, FlatList, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Check, Lock, Search, X } from 'lucide-react-native';
import Text from '../components/AppText';
import { BookingAvatar, formatShare, GroupScreen, groupScrollStyle, InvitationNotice, invitationDuration } from '../components/GroupInvitationUI';
import useGroupInvitationViewModel from '../../viewmodels/useGroupInvitationViewModel';
import { formatHistoryDate, formatSessionRange } from '../../utils/bookingHistory';

const EMPTY_BOOKING = {};

export default function GroupInvitationScreen({ navigation, route }) {
  const booking = route?.params || EMPTY_BOOKING;
  const returnTo = ['Booking', 'Bookings'].includes(booking.returnTo) ? 'Bookings' : 'Home';
  const goBack = useCallback(() => navigateBookingTab(navigation, returnTo), [navigation, returnTo]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [goBack]));
  const vm = useGroupInvitationViewModel(booking, () => navigateBookingTab(navigation, 'BookingHistory', { screen: 'MyBookings' }));
  const selected = vm.selectedFriends;
  const atCapacity = Boolean(vm.data && selected.length >= vm.data.maxInvitees);
  const organizerOnly = vm.data?.pod.capacity === 1;
  const slot = vm.data?.slot;

  return (
    <GroupScreen title="Invite Friends" navigation={navigation} onBack={goBack}>
      <FlatList
        style={groupScrollStyle}
        data={vm.visibleFriends}
        extraData={selected}
        keyExtractor={(friend) => friend.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}
        ListHeaderComponent={
          <View className="mb-3">
            {vm.data && slot && (
              <View className="mb-3 gap-2 rounded-2xl border border-[#303030] bg-[#171717] p-4">
                <Text className="text-base font-bold text-white">{vm.data.pod.name}</Text>
                <Text className="text-xs text-[#A0A0A0]">{formatHistoryDate(slot.startTime, true)}{' \u00b7 '}{formatSessionRange(slot.startTime, slot.endTime)}</Text>
                <Text className="text-xs text-[#A0A0A0]">{invitationDuration(slot.startTime, slot.endTime)}</Text>
                <View className="flex-row flex-wrap justify-between gap-2">
                  <Text className="text-sm font-semibold text-white">{selected.length} selected{' \u00b7 '}{vm.totalPeople} {vm.totalPeople === 1 ? 'participant' : 'participants'}</Text>
                  <Text className="text-xs text-[#A0A0A0]">Capacity {vm.data.pod.capacity}</Text>
                </View>
                <Text className="text-xs text-[#A0A0A0]">Booking total {formatShare(vm.bookingTotal)}</Text>
                {vm.pricePerPerson != null && (
                  <Text className="text-sm font-bold text-[#B6FF00]">Estimated share per person {formatShare(vm.pricePerPerson)}</Text>
                )}
                <Text className="text-xs text-[#A0A0A0]">Shares may change if the participant list changes.</Text>
              </View>
            )}
            {vm.data?.enabled === null && (
              <InvitationNotice error="Could not verify Group Booking availability on this server." onRetry={vm.retry} />
            )}
            {!!vm.eligibilityError && <InvitationNotice error={vm.eligibilityError} onRetry={vm.retry} />}
            {organizerOnly && (
              <View className="mb-3">
                <InvitationNotice text="This pod has room for one person. Choose a pod with at least two seats to invite friends." />
                <TouchableOpacity accessibilityRole="button" className="min-h-11 self-start justify-center px-3"
                  onPress={() => navigateBookingTab(navigation, 'PodDetails', { ...booking, selectedTime: booking.startTime, returnTo: 'Booking' })}>
                  <Text className="text-sm font-semibold text-[#B6FF00]">Choose a different pod</Text>
                </TouchableOpacity>
              </View>
            )}
            <View className="flex-row items-center gap-2 rounded-xl border border-[#303030] bg-[#171717] px-3">
              <Search size={17} color="#A0A0A0" />
              <TextInput
                className="min-h-11 flex-1 text-sm text-white" value={vm.searchQuery} onChangeText={vm.setSearchQuery}
                placeholder="Search accepted friends" placeholderTextColor="#A0A0A0" accessibilityLabel="Search accepted friends"
                autoCorrect={false} autoCapitalize="none" editable={!vm.sending}
              />
            </View>
            {selected.length > 0 && (
              <View className="mt-3 flex-row flex-wrap gap-2">
                {selected.map((friend) => (
                  <TouchableOpacity key={friend.id} accessibilityRole="button" accessibilityLabel={'Remove ' + friend.name}
                    onPress={() => vm.toggleFriend(friend.id)} disabled={vm.sending}
                    className="min-h-11 max-w-full flex-row items-center gap-2 rounded-full border border-[#303030] bg-[#222222] px-3">
                    <Text className="min-w-0 flex-shrink text-xs font-semibold text-white">{friend.name}</Text>
                    <X size={14} color="#B6FF00" />
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {atCapacity && !organizerOnly && <Text className="mt-2 text-xs text-[#A0A0A0]">The planned group is full.</Text>}
          </View>
        }
        ListEmptyComponent={<InvitationNotice loading={!vm.data && !vm.error} error={vm.error} onRetry={vm.retry}
          text={vm.searchQuery.trim() ? 'No accepted friends match your search.' : 'You have no accepted friends available to invite.'} />}
        renderItem={({ item }) => {
          const checked = selected.some((friend) => friend.id === item.id);
          const disabled = vm.sending || (!checked && (atCapacity || item.available !== true));
          return (
            <TouchableOpacity onPress={() => vm.toggleFriend(item.id)} disabled={disabled} accessibilityRole="checkbox"
              accessibilityState={{ checked, disabled }}
              className="mb-2 min-h-14 flex-row items-center gap-3 rounded-xl border px-3 py-2"
              style={{ borderColor: checked ? '#B6FF00' : '#303030', backgroundColor: checked ? '#242C13' : '#171717' }}>
              <BookingAvatar name={item.name} uri={item.profile_picture_url} />
              <View className="min-w-0 flex-1">
                <Text className={item.available ? 'text-sm font-semibold text-white' : 'text-sm font-semibold text-[#A0A0A0]'}>{item.name}</Text>
                <Text className={item.available === false ? 'text-xs text-[#F87171]' : 'text-xs text-[#A0A0A0]'}>
                  {item.available === true ? 'Available' : item.available === false ? 'Unavailable'
                    : vm.checkingEligibility ? 'Checking eligibility…' : 'Eligibility not checked'}
                </Text>
              </View>
              <View className={'h-6 w-6 items-center justify-center rounded-md border ' + (checked ? 'border-[#B6FF00] bg-[#B6FF00]' : 'border-[#505050]')}>
                {checked && <Check size={15} color="#000000" />}
                {!checked && item.available !== true && <Lock size={14} color="#A0A0A0" />}
              </View>
            </TouchableOpacity>
          );
        }}
      />
      <View className="border-t border-[#303030] px-5 pb-2 pt-3">
        <Text className="text-xs font-semibold text-white">Automatic Wallet Payment</Text>
        {vm.data?.enabled === false && (
          <Text className="text-xs text-[#A0A0A0]">Group reservations are disabled on this server.</Text>
        )}
        {vm.data?.enabled === true && vm.pricePerPerson != null && (
          <Text className="text-xs text-[#A0A0A0]">
            Sending authorizes exactly {formatShare(vm.pricePerPerson)} from your wallet. Payment is deducted only after everyone accepts their current share.
          </Text>
        )}
        {vm.organizerAvailable === false && selected.length > 0 && (
          <Text className="text-xs text-[#F87171]">Your wallet does not cover the currently selected share.</Text>
        )}
        {!!vm.submitError && <Text className="text-xs text-[#F87171]">{vm.submitError}</Text>}
        <TouchableOpacity disabled={!vm.canSend} onPress={vm.sendInvitations} accessibilityRole="button" accessibilityState={{ disabled: !vm.canSend }}
          className={`mt-2 min-h-12 items-center justify-center rounded-xl px-3 ${vm.canSend ? 'bg-[#B6FF00]' : 'bg-[#555555]'}`}>
          <Text className={`text-center text-sm font-bold ${vm.canSend ? 'text-black' : 'text-white'}`}>Confirm &amp; Send Invitations</Text>
        </TouchableOpacity>
      </View>
    </GroupScreen>
  );
}
