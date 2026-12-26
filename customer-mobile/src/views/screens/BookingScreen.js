import { navigateBookingTab } from '../../navigation/bookingRoutes';
import React, { useEffect, useState } from 'react';
import Text from '../components/AppText';

import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import {
  CalendarDays,
  Clock,
  ChevronRight,
  Dumbbell,
} from 'lucide-react-native';

import BookingHeader from '../components/BookingHeader';

import CustomCalendar from '../components/CustomCalendar';
import StealthTimePicker from '../components/StealthTimePicker';
import useBookingViewModel from '../../viewmodels/useBookingViewModel';
import useBookingFlow from '../../viewmodels/useBookingFlow';
import { formatDuration } from '../../utils/formatDuration';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const EMPTY_PARAMS = {};

const BookingScreen = ({ navigation, route }) => {
  const params = route?.params || EMPTY_PARAMS;
  const booking = useBookingViewModel();
  const {
    selectedDate,
    selectedDateKey,
    selectedTime,
    selectedSlot,
    selectedPod,
    selectedPodId,
    selectedDuration,
    podsLoading,
    podsError,
    duration,
    bookingType,
    totalPrice,
    totalCurrency,
    endTime,
    cleaningEndTime,
    changeoverDurationMinutes,
    formatDate,
    formatTime,
    selectDate,
    selectBookingType,
    syncBookingParams,
  } = booking;
  const [appliedParams, setAppliedParams] = useState(null);
  const { activeHold, activeHoldSeconds, canContinue, creatingHold, continueToPayment, pickerProps } =
    useBookingFlow(navigation, booking, appliedParams === params);
  let continueLabel = 'Continue to Payment';
  if (activeHoldSeconds > 0 && activeHold.booking_type === 'SHARED') continueLabel = 'View Group Booking';
  if (!activeHoldSeconds && bookingType === 'Group') continueLabel = 'Invite Friends';

  useEffect(() => {
    syncBookingParams(params);
    setAppliedParams(params);
  }, [params, syncBookingParams]);

  // Navigate to Pod Details only when user wants to change pod
  const handleChangePod = () => {
    navigateBookingTab(navigation, 'PodDetails', {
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

      <BookingHeader title="New Booking" />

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

          <CustomCalendar minDate={booking.minDate} maxDate={booking.maxDate}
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
        <View className="mb-6">
          <Text className="text-white text-lg font-bold mb-3">Select Time</Text>
          <StealthTimePicker {...pickerProps} />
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
                <View className="flex-row min-h-12 rounded-lg overflow-hidden">
                  <View
                    className="bg-[#B6FF00] items-center justify-center px-1 py-2"
                    style={{ flex: selectedDuration?.durationMinutes || 1 }}
                  >
                    <Text className="text-center text-black text-[10px] font-bold">
                      Workout · {formatDuration(selectedDuration?.durationMinutes)}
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

            <View className="flex-row justify-between gap-3 mb-4">
              <Text className="text-[#A0A0A0] text-xs">
                Duration
              </Text>

              <Text className="min-w-0 flex-1 text-right text-white text-xs font-semibold">
                {formatDuration(selectedDuration?.durationMinutes) || '--'}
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
            canContinue
              ? 'bg-[#B6FF00]'
              : 'bg-[#555555]'
          }`}
          onPress={() => continueToPayment()}
          disabled={!canContinue}
          activeOpacity={0.85}
        >
          {creatingHold && <ActivityIndicator color={BACKGROUND} style={{ marginRight: 8 }} />}
          <Text className="text-black font-bold text-sm">
            {creatingHold ? 'Checking reservation...' : continueLabel}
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
