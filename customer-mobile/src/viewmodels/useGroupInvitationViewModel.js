import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { createGroupInvitations, getBookingFriends, getFriendWalletEligibility, getGroupBookingPod, getGroupSlotAvailability, getGroupCapabilities } from '../services/groupBookingService';
import { searchBookingFriends, toggleBookingFriend } from '../utils/groupInvitations';

export default function useGroupInvitationViewModel(booking, onCreated) {
  const { selectedPodId: podId, selectedDateKey: date, durationId, startTime, selectionKey } = booking;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [quote, setQuote] = useState(null);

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
    Promise.all([getBookingFriends(signal), getGroupBookingPod(podId, signal), getGroupSlotAvailability({ podId, date, durationId }, signal),
      getGroupCapabilities(signal).catch(() => ({ twoRounds: null }))])
      .then(([friends, pod, availability, capabilities]) => {
        if (signal.aborted) return;
        const slot = availability.slots.find((item) => Date.parse(item.startTime) === Date.parse(startTime));
        if (!pod || !slot || availability.selectionKey !== selectionKey) {
          setError('This session is no longer available. Choose another time.');
          return;
        }
        const capacity = Number(pod.capacity);
        if (!Number.isInteger(capacity) || capacity < 1) {
          setError('Could not verify the capacity of this pod. Try again.');
          return;
        }
        const maxInvitees = capacity - 1;
        setSelectedIds((ids) => ids.filter((id) => friends.some((friend) => friend.id === id)).slice(0, maxInvitees));
        setData({ friends, pod, slot, maxInvitees, enabled: capabilities.twoRounds });
      })
      .catch((requestError) => {
        if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load accepted friends and verify the session. Check your connection and try again.');
      });
    return () => controller.abort();
  }, [attempt, date, durationId, podId, startTime, selectionKey]));

  const count = selectedIds.length + 1;
  useFocusEffect(useCallback(() => {
    if (!data?.enabled || !data.maxInvitees || !data.friends.length) return undefined;
    const controller = new AbortController();
    getFriendWalletEligibility({
      podId, durationId, startTime, participantCount: Math.max(2, count), selectedFriendIds: selectedIds,
    }, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setQuote({
          ...response, data, selectedIds, eligibility: new Map(response.friends.map(({ id, available }) => [id, available])),
        });
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setQuote({ data, selectedIds, error: requestError.response?.data?.message || 'Could not check wallet eligibility. Try again.' });
      });
    return () => controller.abort();
  }, [count, data, durationId, podId, selectedIds, startTime]));

  const currentQuote = quote?.data === data && quote?.selectedIds === selectedIds ? quote : null;
  const checkingEligibility = Boolean(data?.enabled && data.maxInvitees && data.friends.length && !currentQuote);
  const friends = (data?.friends || []).map((friend) => ({ ...friend, available: currentQuote?.eligibility?.get(friend.id) }));
  const selectedFriends = friends.filter((friend) => selectedIds.includes(friend.id));
  const totalPeople = selectedFriends.length + 1;
  const pricePerPerson = currentQuote?.organizerShareCents != null ? currentQuote.organizerShareCents / 100 : null;
  const canSend = Boolean(data?.enabled && selectedFriends.length > 0 && !sending && currentQuote?.requestKey
    && currentQuote.organizerAvailable && selectedFriends.every((friend) => friend.available));
  const toggleFriend = (id) => {
    if (!inFlight.current && friends.some((friend) => friend.id === id && (friend.available || selectedIds.includes(id)))) {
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
        podId, durationId, ...(selectionKey && { selectionKey }), startTime: data.slot.startTime,
        requestKey: currentQuote.requestKey, amountCents: currentQuote.organizerShareCents,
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
    data, error, submitError, sending, canSend, selectedFriends, totalPeople, pricePerPerson,
    checkingEligibility, eligibilityError: currentQuote?.error, organizerAvailable: currentQuote?.organizerAvailable,
    bookingTotal: currentQuote?.totalCents != null ? currentQuote.totalCents / 100 : data?.slot.price,
    searchQuery, setSearchQuery, visibleFriends: searchBookingFriends(friends, searchQuery),
    toggleFriend, sendInvitations, retry: () => setAttempt((current) => current + 1),
  };
}
