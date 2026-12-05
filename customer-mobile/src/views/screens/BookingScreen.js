import React, { useCallback, useEffect, useRef, useState } from 'react';
import Text from '../components/AppText';

import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  ActivityIndicator,
  AppState,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import {
  ArrowLeft,
  CalendarDays,
  Clock,
  ChevronRight,
  Dumbbell,
} from 'lucide-react-native';

import CustomCalendar from '../components/CustomCalendar';
import BookingTimeWheels from '../components/BookingTimeWheels';
import useBookingViewModel from '../../viewmodels/useBookingViewModel';
import {
  consumeExpiredBookingHold,
  createBookingHold,
  getActiveBookingHold,
  getBookingHoldRemainingSeconds,
  validateActiveBookingHold,
} from '../../services/bookingHoldService';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';
const BACKGROUND = '#000000';

const BookingScreen = ({ navigation, route }) => {
  const params = route?.params || {};
  const {
    selectedDate,
    selectedDateKey,
    selectedTime,
    selectedSlot,
    selectedPod,
    selectedPodId,
    selectedDuration,
    durations,
    durationsLoading,
    durationsError,
    podsLoading,
    podsError,
    availabilityLoading,
    availabilityError,
    duration,
    bookingType,
    totalPrice,
    totalCurrency,
    endTime,
    cleaningEndTime,
    changeoverDurationMinutes,
    startOptions,
    endOptions,
    selectedSlotIsValid,
    formatDate,
    formatTime,
    selectDate,
    selectTime,
    selectEndTime,
    selectBookingType,
    syncBookingParams,
    refreshAvailability,
    getPaymentNavigationParams,
    clearSelectedTime,
  } = useBookingViewModel();
  const firstFocus = useRef(true);
  const [creatingHold, setCreatingHold] = useState(false);
  const creatingHoldRef = useRef(false);
  const [activeHold, setActiveHold] = useState(() => getActiveBookingHold());
  const [, setHoldTick] = useState(0);

  const syncActiveHold = useCallback(() => {
    const hold = getActiveBookingHold();
    const expired = consumeExpiredBookingHold();
    setActiveHold(hold);
    if (expired) {
      clearSelectedTime();
      refreshAvailability();
    }
    setHoldTick((tick) => tick + 1);
  }, [clearSelectedTime, refreshAvailability]);

  useEffect(() => {
    syncBookingParams(params);
  }, [
    params.selectedDateKey,
    params.selectedDate,
    params.selectedTime,
    params.selectedPodId,
    params.selectedPod?.id,
    params.durationId,
    params.durationMinutes,
    params.duration,
    params.bookingType,
    syncBookingParams,
  ]);

  useFocusEffect(
    useCallback(() => {
      syncActiveHold();
      if (firstFocus.current) {
        firstFocus.current = false;
      }
      else refreshAvailability();
      const timer = setInterval(syncActiveHold, 1000);
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') syncActiveHold();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, [refreshAvailability, syncActiveHold])
  );

  // Navigate to Pod Details only when user wants to change pod
  const handleChangePod = () => {
    navigation.navigate('PodDetails', {
      ...params,
      selectedPod,
      selectedPodId,
      selectedDate: selectedDate.toISOString(),
      selectedDateKey,
      selectedTime: selectedTime?.toISOString(),
      duration,
      durationId: selectedDuration?.id,
      durationMinutes: selectedDuration?.durationMinutes,
      durationLabel: selectedDuration?.displayLabel,
      bookingType,
      totalPrice,
      returnTo: 'Booking',
    });
  };

  // Check selected time
  // Continue with the selected availability
  const handleContinue = async () => {
    if (creatingHoldRef.current) return;
    const currentHold = getActiveBookingHold();
    const expiredHold = !currentHold && consumeExpiredBookingHold();
    if (expiredHold) {
      setActiveHold(null);
      clearSelectedTime();
      refreshAvailability();
      Alert.alert('Reservation expired', 'Your held time is no longer reserved. Select an available time to continue.');
      return;
    }
    if (currentHold) {
      creatingHoldRef.current = true;
      setCreatingHold(true);
      try {
        const validated = await validateActiveBookingHold();
        if (validated.expired || !validated.booking) {
          clearSelectedTime();
          refreshAvailability();
          setActiveHold(null);
          Alert.alert('Reservation expired', 'Your held time is no longer reserved. Select an available time to continue.');
          return;
        }
        navigation.getParent()?.navigate('Payment', {
          ...(validated.booking.bookingParams || getPaymentNavigationParams()),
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
    if (!selectedPodId) {
      Alert.alert(
        'Select a Pod',
        'Please select a fitness pod before continuing.'
      );
      return;
    }

    if (!selectedSlotIsValid) {
      Alert.alert(
        'Select a Time Slot',
        'Please select an available time slot before continuing.'
      );
      return;
    }

    if (bookingType === 'Group') {
      Alert.alert(
        'Group booking unavailable',
        'Group invitations will be available after a real booking reservation is supported.'
      );
      return;
    }

    creatingHoldRef.current = true;
    setCreatingHold(true);
    try {
      const bookingParams = getPaymentNavigationParams();
      const heldBooking = await createBookingHold(bookingParams);
      setActiveHold(heldBooking);
      navigation.getParent()?.navigate('Payment', {
        ...bookingParams,
        bookingHold: heldBooking,
      });
    } catch (error) {
      Alert.alert(
        error.response?.status === 409 ? 'Time slot no longer available' : 'Unable to reserve this time',
        error.response?.data?.message || error.message || 'Please choose another available time and try again.'
      );
    } finally {
      creatingHoldRef.current = false;
      setCreatingHold(false);
    }
  };

  const activeHoldSeconds = activeHold
    ? getBookingHoldRemainingSeconds(activeHold)
    : 0;

  return (
    <SafeAreaView
      style={{
        flex: 1,
        backgroundColor: BACKGROUND,
      }}
      // The tab bar owns the bottom safe area. Applying it here as well leaves
      // a second inset between this screen's action and the tab bar.
      edges={['top', 'left', 'right']}
    >
      <StatusBar
        barStyle="light-content"
        backgroundColor={BACKGROUND}
      />

      {/* Header */}
      <View className="flex-row items-center px-5 py-4 border-b border-[#303030]">
        <TouchableOpacity
          className="w-10 h-10 rounded-full bg-[#171717] items-center justify-center"
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <ArrowLeft size={23} color={WHITE} />
        </TouchableOpacity>

        <View className="flex-1 ml-4">
          <Text className="text-white text-base font-bold">
            Booking details
          </Text>
        </View>

        <Text className="text-white text-xl font-extrabold">
          FitPod
        </Text>
      </View>

      <ScrollView
        style={{
          flex: 1,
          backgroundColor: BACKGROUND,
        }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 20,
          paddingBottom: 25,
        }}
        showsVerticalScrollIndicator={false}
      >

        {activeHold && activeHoldSeconds > 0 && (
          <View className="bg-[#171717] border border-[#B6FF00] rounded-2xl p-4 mb-6">
            <View className="flex-row items-center justify-between">
              <Text className="text-[#B6FF00] text-[10px] font-bold tracking-widest">YOUR TEMPORARY RESERVATION</Text>
              <Text className={`text-lg font-extrabold ${activeHoldSeconds < 60 ? 'text-[#FFB020]' : 'text-[#B6FF00]'}`}>
                {`${String(Math.floor(activeHoldSeconds / 60)).padStart(2, '0')}:${String(activeHoldSeconds % 60).padStart(2, '0')}`}
              </Text>
            </View>
            <Text className="text-white text-sm font-semibold mt-3">
              {new Date(activeHold.start_time).toLocaleDateString('en-GB', {
                weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Asia/Colombo',
              })}
              {' · '}
              {new Date(activeHold.start_time).toLocaleTimeString('en-US', {
                hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo',
              })}
              {' – '}
              {new Date(activeHold.end_time).toLocaleTimeString('en-US', {
                hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo',
              })}
            </Text>
            <Text className="text-[#A0A0A0] text-xs mt-1">This time is held for you while you complete payment.</Text>
          </View>
        )}

        {/* Introduction */}
        <View className="mb-6">
          <Text className="text-white text-[27px] font-extrabold">
            Reserve your time.
          </Text>

          <Text className="text-[#A0A0A0] text-sm mt-2">
            Make time for you.
          </Text>
        </View>

        {/* Selected Pod */}
        <View className="bg-[#171717] rounded-2xl border border-[#303030] p-4 mb-6">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-white text-lg font-bold">
              Selected Pod
            </Text>

            <TouchableOpacity
              onPress={handleChangePod}
              activeOpacity={0.7}
            >
              <Text className="text-[#B6FF00] text-xs font-bold">
                Change Pod
              </Text>
            </TouchableOpacity>
          </View>

          {podsLoading ? (
            <View className="flex-row items-center py-3"><ActivityIndicator color={GREEN} /><Text className="text-[#A0A0A0] ml-3">Loading available pods...</Text></View>
          ) : podsError ? (
            <Text className="text-red-400 text-sm">Unable to load pods. Please try again later.</Text>
          ) : selectedPod ? (
            <View className="flex-row items-center">
              <View className="w-14 h-14 rounded-xl bg-[#252525] items-center justify-center">
                <Dumbbell size={27} color={GREEN} />
              </View>

              <View className="flex-1 ml-3">
                <Text className="text-white text-base font-bold">
                  {selectedPod.name}
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-1">
                  {selectedPod.location || 'Private Fitness Pod'}
                </Text>

                <Text className="text-[#B6FF00] text-xs font-bold mt-1">
                  Prices shown for each available time
                </Text>
              </View>

              <View className="bg-[#252525] rounded-full px-3 py-1">
                <Text className="text-[#B6FF00] text-[10px] font-bold">
                  SELECTED
                </Text>
              </View>
            </View>
          ) : (
            <View>
              <Text className="text-white text-base font-bold mb-2">No Pods Available</Text>
              <Text className="text-[#999999] text-sm">
                There are currently no selectable fitness pods. You cannot continue with this booking.
              </Text>
            </View>
          )}
        </View>

        {/* Date Selection */}
        <View className="bg-[#171717] rounded-2xl border border-[#303030] p-4 mb-6">
          <View className="flex-row items-center justify-between mb-5">
            <Text className="text-white text-lg font-bold">
              Select Date
            </Text>

            <CalendarDays size={19} color={GREEN} />
          </View>

          <CustomCalendar
            selectedDate={selectedDate}
            onDateSelect={selectDate}
          />

          <View className="mt-5">
            <Text className="text-[#A0A0A0] text-[10px] font-bold tracking-wider mb-2">
              SELECTED DATE
            </Text>

            <View className="h-12 bg-[#222222] border border-[#303030] rounded-xl px-3 flex-row items-center justify-between">
              <Text className="text-white text-sm">
                {formatDate(selectedDate)}
              </Text>

              <CalendarDays size={17} color={GREEN} />
            </View>
          </View>
        </View>

        {/* Time Selection */}
        <View className="mb-6 bg-[#171717] rounded-2xl border border-[#303030] p-4">
          <Text className="text-white text-lg font-bold mb-4">Select Time</Text>
          <BookingTimeWheels
            startOptions={startOptions}
            endOptions={endOptions}
            selectedStartTime={selectedTime}
            selectedEndTime={endTime}
            onSelectStart={selectTime}
            onSelectEnd={(option) => option && selectEndTime(option.duration.id)}
            loading={availabilityLoading || podsLoading || durationsLoading}
          />
          {(availabilityError || podsError || durationsError) && (
            <Text className="text-red-400 text-xs mt-3">{availabilityError || podsError || durationsError}</Text>
          )}
        </View>

        {/* Booking Type */}
        <View className="mb-6">
          <Text className="text-white text-lg font-bold mb-4">
            Booking Type
          </Text>

          <View className="flex-row gap-2">
            {['Individual', 'Group'].map((type) => {
              const selected = bookingType === type;

              return (
                <TouchableOpacity
                  key={type}
                  className={`flex-1 py-3 rounded-xl items-center border ${
                    selected
                      ? 'bg-[#B6FF00] border-[#B6FF00]'
                      : 'bg-[#171717] border-[#303030]'
                  }`}
                  onPress={() => selectBookingType(type)}
                  activeOpacity={0.8}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      selected ? 'text-black' : 'text-white'
                    }`}
                  >
                    {type}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Pod Availability */}
        <View className="mb-6">
          <View className="flex-row items-center justify-between mb-4">
            <View>
              <Text className="text-white text-lg font-bold">
                Pod Availability
              </Text>

              <Text className="text-[#A0A0A0] text-xs mt-1">
                Your private fitness space
              </Text>
            </View>

            <Clock size={20} color={GREEN} />
          </View>

          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4">
            <Text className="text-white text-sm font-bold mb-4">
              Selected Session
            </Text>

            {selectedSlot ? (
              <>
                <View className="flex-row h-12 rounded-lg overflow-hidden">
                  <View
                    className="bg-[#B6FF00] items-center justify-center px-1"
                    style={{ flex: selectedDuration?.durationMinutes || 1 }}
                  >
                    <Text className="text-black text-[10px] font-bold" numberOfLines={1}>
                      Workout · {selectedDuration?.durationMinutes} min
                    </Text>
                  </View>
                  {changeoverDurationMinutes > 0 && (
                    <View
                      className="bg-[#555555] items-center justify-center px-1"
                      style={{ flex: changeoverDurationMinutes }}
                    >
                      <Text className="text-white text-[9px] font-semibold" numberOfLines={1}>
                        {changeoverDurationMinutes >= 10
                          ? `Wrap-up · ${changeoverDurationMinutes} min`
                          : 'Wrap-up'}
                      </Text>
                    </View>
                  )}
                </View>

                <View className="flex-row justify-between mt-3">
                  <View className="flex-1 items-start">
                    <Text className="text-[#A0A0A0] text-[9px]">Session start</Text>
                    <Text className="text-white text-[10px] font-semibold mt-1">
                      {formatTime(selectedTime)}
                    </Text>
                  </View>
                  <View className="flex-1 items-center">
                    <Text className="text-[#A0A0A0] text-[9px] text-center">Wrap-up starts</Text>
                    <Text className="text-white text-[10px] font-semibold mt-1">
                      {formatTime(endTime)}
                    </Text>
                  </View>
                  <View className="flex-1 items-end">
                    <Text className="text-[#A0A0A0] text-[9px] text-right">Session end</Text>
                    <Text className="text-white text-[10px] font-semibold mt-1">
                      {formatTime(cleaningEndTime)}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <Text className="text-[#A0A0A0] text-xs">Select an available time to see your session timeline.</Text>
            )}
          </View>
        </View>

        {/* Booking Information */}
        <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4 mb-6">
          <Text className="text-[#B6FF00] text-sm font-bold mb-2">
            Your space. Your pace.
          </Text>

          <Text className="text-[#A0A0A0] text-xs leading-5">
            Enjoy your workout in a private environment.
            The pod is reserved exclusively for your selected booking.
          </Text>
        </View>

        {/* Price Summary */}
        <View className="mb-5">
          <Text className="text-white text-lg font-bold mb-4">
            Booking Summary
          </Text>

          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4">
            <View className="flex-row justify-between mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                Date
              </Text>

              <Text className="text-white text-xs font-semibold">
                {formatDate(selectedDate)}
              </Text>
            </View>

            <View className="flex-row justify-between mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                Start Time
              </Text>

              <Text className="text-white text-xs font-semibold">
                {selectedTime ? formatTime(selectedTime) : '--'}
              </Text>
            </View>

            <View className="flex-row justify-between mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                End Time
              </Text>

              <Text className="text-white text-xs font-semibold">
                {endTime ? formatTime(endTime) : '--'}
              </Text>
            </View>

            <View className="flex-row justify-between mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                Duration
              </Text>

              <Text className="text-white text-xs font-semibold">
                {selectedDuration?.displayLabel || '--'}
              </Text>
            </View>

            <View className="flex-row justify-between mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                Booking Type
              </Text>

              <Text className="text-white text-xs font-semibold">
                {bookingType}
              </Text>
            </View>

            <View className="border-t border-[#303030] pt-4 mt-1">
              <View className="flex-row justify-between items-center">
                <Text className="text-white text-sm font-bold">
                  Total Price
                </Text>

                <Text className="text-[#B6FF00] text-xl font-extrabold">
                  {selectedSlot
                    ? `${totalCurrency} ${Number(totalPrice).toLocaleString('en-LK')}`
                    : '--'}
                </Text>
              </View>

              <Text className="text-[#A0A0A0] text-[10px] mt-3">
                Session ends at{' '}
                {cleaningEndTime
                  ? formatTime(cleaningEndTime)
                  : '--'}
              </Text>
            </View>
          </View>
        </View>

      </ScrollView>

      {/* Continue Button */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: 8,
          backgroundColor: BACKGROUND,
          borderTopWidth: 1,
          borderTopColor: '#303030',
        }}
      >
        <TouchableOpacity
          className={`h-14 rounded-xl flex-row items-center justify-center ${
            (selectedSlotIsValid || activeHoldSeconds > 0) && selectedPodId && !podsLoading && !availabilityLoading && !creatingHold
              ? 'bg-[#B6FF00]'
              : 'bg-[#555555]'
          }`}
          onPress={handleContinue}
          disabled={(!selectedSlotIsValid && activeHoldSeconds <= 0) || !selectedPodId || podsLoading || podsError || availabilityLoading || durationsLoading || !selectedDuration || creatingHold}
          activeOpacity={0.85}
        >
          {creatingHold && <ActivityIndicator color={BACKGROUND} style={{ marginRight: 8 }} />}
          <Text className="text-black font-bold text-sm">
            {creatingHold ? 'Checking reservation...' : 'Continue to Payment'}
          </Text>

          <ChevronRight
            size={20}
            color={BACKGROUND}
            style={{ marginLeft: 5 }}
          />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default BookingScreen;
