import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { createGroupInvitations, getBookingFriends, getFriendWalletEligibility, getGroupBookingPod, getGroupSlotAvailability } from '../services/groupBookingService';
import { organizerShare, searchBookingFriends, toggleBookingFriend } from '../utils/groupInvitations';

export default function useGroupInvitationViewModel(booking, onCreated) {
  const { selectedPodId: podId, selectedDateKey: date, durationId, startTime } = booking;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [plannedSize, setPlannedSize] = useState(null);

  useFocusEffect(useCallback(() => {
    if (!podId || !date || !durationId || !startTime) {
      setError('Return to New Booking and select an available session first.');
      return undefined;
    }
    const controller = new AbortController();
    const { signal } = controller;
    setData(null);
    setError('');
    setSubmitError('');
    Promise.all([getBookingFriends(signal), getGroupBookingPod(podId, signal), getGroupSlotAvailability({ podId, date, durationId }, signal)])
      .then(async ([friends, pod, availability]) => {
        if (signal.aborted) return;
        const slot = availability.slots.find((item) => Date.parse(item.startTime) === Date.parse(startTime));
        if (!pod || !slot) {
          setError('This session is no longer available. Choose another time.');
          return;
        }
        const capacity = Number(pod.capacity);
        if (!Number.isInteger(capacity) || capacity < 1) {
          setError('Could not verify the capacity of this pod. Try again.');
          return;
        }
        const groupSize = Math.min(plannedSize ?? capacity, capacity);
        let eligibilityError = '';
        let eligibility = new Map();
        if (groupSize > 1 && friends.length) {
          try {
            const rows = await getFriendWalletEligibility({ podId, durationId, startTime, participantCount: groupSize }, signal);
            eligibility = new Map(rows.map(({ id, available }) => [id, available === true]));
          } catch (requestError) {
            eligibilityError = requestError.response?.data?.message || 'Could not check wallet eligibility. Try again.';
          }
        }
        if (signal.aborted) return;
        const visible = friends.map((friend) => ({ ...friend, available: eligibility.get(friend.id) }));
        const maxInvitees = groupSize - 1;
        if (!eligibilityError) setSelectedIds((ids) => ids.filter((id) => eligibility.get(id)).slice(0, maxInvitees));
        setData({ friends: visible, pod, slot, maxInvitees, groupSize, eligibilityError });
      })
      .catch((requestError) => {
        if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load accepted friends and verify the session. Check your connection and try again.');
      });
    return () => controller.abort();
  }, [attempt, date, durationId, plannedSize, podId, startTime]));

  const friends = data?.friends || [];
  const selectedFriends = friends.filter((friend) => selectedIds.includes(friend.id));
  const totalPeople = selectedFriends.length + 1;
  const pricePerPerson = organizerShare(data?.slot.price, data?.groupSize);
  const canSend = Boolean(data && selectedFriends.length > 0 && selectedFriends.length === data.maxInvitees
    && selectedFriends.every((friend) => friend.available) && pricePerPerson !== null && !sending);
  const toggleFriend = (id) => {
    if (!inFlight.current && data?.friends.some((friend) => friend.id === id && (friend.available || selectedIds.includes(id)))) {
      setSelectedIds((current) => toggleBookingFriend(current, id, data.maxInvitees));
    }
  };

  const sendInvitations = async () => {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setSubmitError('');
    try {
      const result = await createGroupInvitations({
        podId, durationId, startTime: data.slot.startTime,
        inviteeCustomerProfileIds: selectedFriends.map((friend) => friend.id),
      });
      setSelectedIds([]);
      setSearchQuery('');
      onCreated(result.booking.id);
    } catch (requestError) {
      setSubmitError(requestError.response?.data?.message || 'Could not send invitations. Refresh to check the session and your eligible friends.');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return {
    data, error, submitError, sending, canSend, selectedFriends, totalPeople, pricePerPerson, setPlannedSize,
    searchQuery, setSearchQuery, visibleFriends: searchBookingFriends(friends, searchQuery),
    toggleFriend, sendInvitations, retry: () => setAttempt((current) => current + 1),
  };
}
