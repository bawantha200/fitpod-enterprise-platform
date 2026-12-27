import { navigateBookingTab } from '../navigation/bookingRoutes';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import {
  consumeExpiredBookingHold,
  createBookingHold,
  getActiveBookingHold,
  getBookingHoldRemainingSeconds,
  validateActiveBookingHold,
} from '../services/bookingHoldService';

export default function useBookingFlow(navigation, booking, ready) {
  const isFocused = useIsFocused();
  const [activeHold, setActiveHold] = useState(getActiveBookingHold);
  const [creatingHold, setCreatingHold] = useState(false);
  const creatingHoldRef = useRef(false);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [, setHoldTick] = useState(0);
  const { clearSelectedTime, refreshAvailability, reconcileBookingTime } = booking;

  const clearExpiredSelection = useCallback(() => {
    setActiveHold(null);
    clearSelectedTime();
    refreshAvailability();
  }, [clearSelectedTime, refreshAvailability]);

  const syncActiveHold = useCallback(() => {
    const hold = getActiveBookingHold();
    setActiveHold(hold);
    if (consumeExpiredBookingHold()) clearExpiredSelection();
    if (hold) setHoldTick((tick) => tick + 1);
  }, [clearExpiredSelection]);

  useFocusEffect(useCallback(() => {
    const sync = () => {
      syncActiveHold();
      if (!getActiveBookingHold()) refreshAvailability();
    };
    sync();
    const timer = setInterval(syncActiveHold, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refreshAvailability, syncActiveHold]));

  useEffect(() => {
    if (isFocused && ready && !activeHold && !getActiveBookingHold() && !pickerBusy) reconcileBookingTime();
  }, [isFocused, ready, activeHold, pickerBusy, reconcileBookingTime]);

  const activeHoldSeconds = activeHold ? getBookingHoldRemainingSeconds(activeHold) : 0;
  const holdingTime = activeHoldSeconds > 0;
  const heldStart = holdingTime ? new Date(activeHold.start_time) : null;
  const heldEnd = holdingTime ? new Date(activeHold.end_time) : null;
  const checkingAvailability = !ready || booking.availabilityLoading || booking.podsLoading || booking.durationsLoading;
  const availabilityError = booking.availabilityError || booking.podsError || booking.durationsError;
  const needsSelection = !holdingTime && !checkingAvailability && !availabilityError
    && !booking.selectedTime;
  const unavailableMessage = booking.startOptions.length
    ? booking.selectionNotice || 'Choose an available start time.'
    : 'No sessions available for this date.';
  const canContinue = !creatingHold && (holdingTime || (isFocused && booking.isSelectedSlotCurrent()
    && !pickerBusy && !checkingAvailability && booking.selectedPodId && !booking.podsError));

  const continueToPayment = async ({ resumeOnly = false } = {}) => {
    if (creatingHoldRef.current) return;
    const currentHold = getActiveBookingHold();
    const showExpired = () => {
      clearExpiredSelection();
      Alert.alert('Reservation expired', 'Your held time is no longer reserved. Select an available time to continue.');
    };

    if (!currentHold && consumeExpiredBookingHold()) {
      showExpired();
      return;
    }

    if (currentHold) {
      if (currentHold.booking_type === 'SHARED') {
        navigateBookingTab(navigation, 'BookingHistory', {
          screen: 'GroupInvitationDetails', params: { bookingId: currentHold.id }, initial: false,
        });
        return;
      }
      creatingHoldRef.current = true;
      setCreatingHold(true);
      try {
        const validated = await validateActiveBookingHold();
        if (validated.expired || !validated.booking) {
          showExpired();
          return;
        }
        (navigation.getParent() ?? navigation).navigate('Payment', {
          ...(validated.booking.bookingParams || booking.getPaymentNavigationParams()),
          bookingHold: validated.booking,
        });
      } catch (error) {
        Alert.alert('Unable to verify reservation', error.response?.data?.message || 'Check your connection and try again.');
      } finally {
        creatingHoldRef.current = false;
        setCreatingHold(false);
      }
      return;
    }

    if (resumeOnly) {
      setActiveHold(null);
      navigateBookingTab(navigation, 'Bookings');
      return;
    }
    if (!isFocused || !ready) return;
    if (!booking.selectedPodId) {
      Alert.alert('Select a Pod', 'Please select a fitness pod before continuing.');
      return;
    }
    if (pickerBusy || !booking.isSelectedSlotCurrent()) {
      Alert.alert('Select a Time Slot', 'Please select an available time slot before continuing.');
      return;
    }
    if (booking.bookingType === 'Group') {
      const state = navigation.getState();
      navigation.navigate('GroupInvitation', {
        ...booking.getPaymentNavigationParams(),
        returnTo: state.routes[state.index].name,
      });
      return;
    }

    creatingHoldRef.current = true;
    setCreatingHold(true);
    try {
      const bookingParams = booking.getPaymentNavigationParams();
      const heldBooking = await createBookingHold(bookingParams);
      setActiveHold(heldBooking);
      (navigation.getParent() ?? navigation).navigate('Payment', {
        ...(heldBooking.bookingParams || bookingParams), bookingHold: heldBooking,
      });
    } catch (error) {
      const stale = [409, 410].includes(error.response?.status);
      if (stale) {
        clearSelectedTime();
        refreshAvailability();
      }
      Alert.alert(
        stale ? 'Time slot no longer available' : 'Unable to reserve this time',
        error.response?.data?.message || 'Check My Bookings for a reservation before retrying.'
      );
    } finally {
      creatingHoldRef.current = false;
      setCreatingHold(false);
    }
  };

  const pickerProps = {
    startOptions: holdingTime ? [heldStart] : booking.startOptions,
    endOptions: holdingTime ? [{
      endTime: heldEnd,
      duration: { durationMinutes: (heldEnd - heldStart) / 60000 },
    }] : booking.endOptions,
    selectedStart: heldStart || booking.selectedTime,
    selectedEnd: heldEnd || booking.endTime,
    onSelectStart: (time) => { if (!getActiveBookingHold()) booking.selectTime(time); },
    onSelectEnd: (option) => { if (option && !getActiveBookingHold()) booking.selectEndTime(option.duration.id); },
    onBusyChange: setPickerBusy,
    loading: !holdingTime && checkingAvailability,
    disabled: holdingTime || creatingHold || !isFocused,
    active: isFocused,
    availabilityError,
    retry: refreshAvailability,
    unavailableMessage: needsSelection ? unavailableMessage : null,
  };

  return { activeHold, activeHoldSeconds, canContinue, creatingHold, continueToPayment, pickerProps };
}
