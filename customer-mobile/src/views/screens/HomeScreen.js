
import React, { useState, useEffect } from 'react';
import Text from '../components/AppText';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  Image,
  StyleSheet,
  RefreshControl,
} from 'react-native';

import {
  Bell,
  UserRound,
  CalendarDays,
  Clock,
  ChevronRight,
  MessageCircle,
} from 'lucide-react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import apiClient from '../../services/api/apiClient';
import useHomeViewModel from '../../viewmodels/useHomeViewModel';
import useBookingViewModel from '../../viewmodels/useBookingViewModel';
import CustomCalendar from '../components/CustomCalendar';
import DurationSelector from '../components/DurationSelector';
import BookingTimeSelector from '../components/BookingTimeSelector';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const WHITE = '#FFFFFF';
const MUTED = '#A0A0A0';

const formatPrice = (price, currency = 'LKR') =>
  `${currency} ${Number(price).toLocaleString('en-LK')}`;

const HomeScreen = ({ navigation }) => {
  const [userName, setUserName] = useState('');
  const [banner, setBanner] = useState(null);
  const [nextBooking, setNextBooking] = useState(null);
  const [bookingLoading, setBookingLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const { connectionStatus, cafeItems, updates } = useHomeViewModel();
  const {
    selectedPod,
    selectedDate,
    selectedTime,
    selectedSlot,
    selectedDuration,
    durations,
    durationsLoading,
    durationsError,
    podsLoading,
    podsError,
    availabilityLoading,
    availabilityError,
    bookingType,
    setBookingType,
    totalPrice,
    totalCurrency,
    endTime,
    cleaningEndTime,
    slots,
    selectedSlotIsValid,
    handleDateChange,
    handleDurationChange,
    handleTimeSelect,
    formatDate,
    formatTime,
    getPaymentNavigationParams,
    refreshAvailability,
  } = useBookingViewModel();

  const loadUser = async () => {
    try {
      const response = await apiClient.get('/auth/me');
      setUserName(response.data.data.name || 'Customer');
    } catch (error) {
      console.log('Failed to load user:', error.message);
    }
  };

  const loadBanner = async () => {
    try {
      const response = await apiClient.get('/banners/active');
      setBanner(response.data.data);
    } catch (error) {
      console.log('Failed to load banner:', error.message);
    }
  };

  const loadNextBooking = async () => {
    try {
      const response = await apiClient.get('/bookings/my');

      const bookings = response.data?.data?.bookings || [];
      const now = new Date();

      const upcomingBookings = bookings
        .filter((booking) => {
          return (
            booking.payment_status === 'COMPLETED' &&
            new Date(booking.start_time) > now
          );
        })
        .sort(
          (a, b) =>
            new Date(a.start_time) - new Date(b.start_time)
        );

      setNextBooking(upcomingBookings[0] || null);
    } catch (error) {
      console.log(
        'Failed to load upcoming booking:',
        error.response?.data || error.message
      );
      setNextBooking(null);
    } finally {
      setBookingLoading(false);
    }
  };

  useEffect(() => {
    loadUser();
  }, []);

  useEffect(() => {
    loadBanner();
  }, []);

  useEffect(() => {
    loadNextBooking();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadUser(),
        loadBanner(),
        loadNextBooking(),
      ]);
      if (refreshAvailability) {
        refreshAvailability();
      }
    } catch (error) {
      console.log('Failed to refresh HomeScreen:', error.message);
    } finally {
      setRefreshing(false);
    }
  };

  // Navigation
  const goTo = (screenName) => {
    if (screenName === 'Home') return;

    const tabRoutes = ['Home', 'Bookings', 'Wallet'];

    if (tabRoutes.includes(screenName)) {
      navigation.navigate(screenName);
      return;
    }

    const rootNavigation = navigation.getParent();
    const rootRoutes =
      rootNavigation?.getState?.()?.routeNames || [];

    if (rootRoutes.includes(screenName)) {
      rootNavigation.navigate(screenName);
    } else {
      console.log(`${screenName} screen is not connected yet`);
    }
  };

  // Continue booking 
  const handleContinue = () => {
    if (!selectedSlotIsValid) {
      Alert.alert(
        'Select a time slot',
        'Please select a valid available start time.'
      );

      setShowTimePicker(true);
      return;
    }

    if (bookingType === 'Group') {
      Alert.alert(
        'Group booking unavailable',
        'Group invitations will be available after a real booking reservation is supported.'
      );
      return;
    }

    navigation.getParent()?.navigate('Payment', getPaymentNavigationParams());
  };

  const bookingDurationMinutes = nextBooking
  ? Math.round(
      (new Date(nextBooking.end_time) - new Date(nextBooking.start_time)) /
        60000
    )
  : 0;

const bookingDuration =
  bookingDurationMinutes >= 60
    ? `${bookingDurationMinutes / 60} hours`
    : `${bookingDurationMinutes} minutes`;

  // Cafe fallback data
  const fallbackCafeItems = [
    {
      id: 'smoothie',
      name: 'Protein smoothie',
      price: 'Rs. 650',
      emoji: '🥤',
    },
    {
      id: 'bowl',
      name: 'Energy bowl',
      price: 'Rs. 900',
      emoji: '🥣',
    },
  ];

  const displayCafeItems = cafeItems?.length
    ? cafeItems.slice(0, 2)
    : fallbackCafeItems;

  return (
    <SafeAreaView
      style={{
        flex: 1,
        backgroundColor: BACKGROUND,
      }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar
        barStyle="light-content"
        backgroundColor={BACKGROUND}
      />

      <ScrollView
        style={{
          flex: 1,
          backgroundColor: BACKGROUND,
        }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: 30,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={GREEN}
            colors={[GREEN]}
          />
        }
      >

        {/* Header */}
        <View className="flex-row items-center justify-between pt-4 pb-6">
          <View className="flex-row items-center">
            <Text className="text-white text-[27px] font-extrabold tracking-tight">
              FitPod
            </Text>

            <View className="w-[7px] h-[7px] rounded-full bg-[#B6FF00] ml-1 mt-3" />
          </View>

          <View className="flex-row items-center gap-3">
            <TouchableOpacity
              className="w-10 h-10 rounded-full bg-[#171717] items-center justify-center border border-[#303030]"
              onPress={() =>
                console.log('Notifications coming soon')
              }
            >
              <Bell size={21} color={WHITE} strokeWidth={1.8} />
            </TouchableOpacity>

            <TouchableOpacity
              className="w-10 h-10 rounded-full bg-[#171717] items-center justify-center border border-[#303030]"
              onPress={() => goTo('Profile')}
            >
              <UserRound size={21} color={WHITE} strokeWidth={1.8} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Welcome */}
        <View className="flex-row items-center justify-between mb-5">
          <View>
            <Text className="text-[#A0A0A0] text-sm mb-1">
              Welcome Back!
            </Text>

            <Text className="text-white text-[22px] font-bold">
              {userName || 'Loading...'}
            </Text>
          </View>

          <View className="bg-[#171717] border border-[#303030] rounded-full px-3 py-2">
            <Text className="text-[#B6FF00] text-[8px] font-bold tracking-wider">
              YOUR SPACE. YOUR PACE.
            </Text>
          </View>
        </View>

        {/* Hero Banner */}
        <View
          style={{
            height: 155,
            width: '100%',
            borderRadius: 16,
            overflow: 'hidden',
            backgroundColor: '#242424',
            marginBottom: 20,
          }}
        >
          {/* Background Image */}
          {banner?.image_url && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
              }}
            >
              <Image
                source={{ uri: banner.image_url }}
                style={{
                  width: '100%',
                  height: '100%',
                }}
                resizeMode="cover"
              />
            </View>
          )}

          {/* Dark Overlay */}
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.5)',
            }}
          />

          {/* Content */}
          <View
            style={{
              flex: 1,
              justifyContent: 'flex-end',
              padding: 20,
            }}
          >
            <Text
              style={{
                color: WHITE,
                fontSize: 23,
                fontWeight: '800',
                maxWidth: 230,
              }}
            >
              {banner?.title || 'Big energy. Just your space.'}
            </Text>

            <View
              style={{
                width: 40,
                height: 4,
                backgroundColor: GREEN,
                borderRadius: 10,
                marginTop: 12,
              }}
            />
          </View>
        </View>

        {/* Pod Information */}
        <View className="mb-6">
          <Text className="text-white text-lg font-bold">
            {selectedPod?.name || 'FitPod Private Fitness Pod'}
          </Text>

          <Text className="text-[#A0A0A0] text-xs mt-2">
            Up to 4 · Treadmill · Dumbbells · Bench · Mat
          </Text>

          <View className="flex-row items-center justify-between mt-3">
            <Text className="text-[#B6FF00] text-base font-bold">
              {podsLoading ? 'Loading available pods...' : selectedPod ? 'Pricing shown per available time' : 'Pod unavailable'}
            </Text>

            <Text className="text-[#777777] text-[10px]">
              {podsError ? 'Unable to load pods' : selectedPod?.location || 'Available at selected times'}
            </Text>
          </View>
        </View>

        {/* Booking Card */}
        <View className="bg-[#171717] rounded-2xl border border-[#303030] p-4 mb-7">

          <View className="flex-row items-center justify-between mb-5">
            <Text className="text-white text-lg font-bold">
              Book Your Pod
            </Text>

            <CalendarDays size={19} color={GREEN} strokeWidth={1.8} />
          </View>

          {/* Date and Start Time */}
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Text className="text-[#A0A0A0] text-xs mb-2">
                Date
              </Text>

              <TouchableOpacity
                className="h-12 bg-[#222222] border border-[#303030] rounded-xl px-3 flex-row items-center justify-between"
                onPress={() => {
                  setShowCalendar(!showCalendar);
                  setShowTimePicker(false);
                }}
              >
                <Text className="text-white text-xs">
                  {formatDate(selectedDate)}
                </Text>

                <CalendarDays size={16} color={MUTED} />
              </TouchableOpacity>
            </View>

            <View className="flex-1">
              <Text className="text-[#A0A0A0] text-xs mb-2">
                Start Time
              </Text>

              <TouchableOpacity
                className={`h-12 border rounded-xl px-3 flex-row items-center justify-between ${
                  selectedSlotIsValid
                    ? 'bg-[#222222] border-[#303030]'
                    : 'bg-[#1e2614] border-[#B6FF00]'
                }`}
                onPress={() => {
                  setShowTimePicker(!showTimePicker);
                  setShowCalendar(false);
                }}
              >
                <Text className="text-white text-xs">
                  {selectedSlotIsValid
                    ? formatTime(selectedTime)
                    : 'Select a slot'}
                </Text>

                <Clock size={16} color={MUTED} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Custom Calendar */}
          {showCalendar && (
            <View className="mt-4">
              <CustomCalendar
                selectedDate={selectedDate}
                onDateSelect={(date) => {
                  handleDateChange(date);
                  setShowCalendar(false);
                  setShowTimePicker(false);
                }}
              />
            </View>
          )}

          {/* Time Slots */}
          {showTimePicker && (
            <View className="mt-5">
              <BookingTimeSelector
                slots={slots}
                selectedStartTime={selectedSlot?.startTime}
                onSelectSlot={(slot) => {
                  handleTimeSelect(slot);
                  setShowTimePicker(false);
                }}
                formatTime={formatTime}
                formatPrice={formatPrice}
                loading={availabilityLoading || durationsLoading || podsLoading}
                error={availabilityError || podsError || durationsError}
              />
            </View>
          )}

          {/* Duration */}
          <View className="mt-5">
            <Text className="text-[#A0A0A0] text-xs mb-3">
              Duration
            </Text>

            <DurationSelector
              durations={durations}
              selectedDurationId={selectedDuration?.id}
              onSelectDuration={handleDurationChange}
              loading={durationsLoading}
              error={durationsError}
            />
          </View>

          {/* Booking Type */}
          <View className="flex-row gap-2 mt-4">
            {['Individual', 'Group'].map((type) => {
              const selected = bookingType === type;

              return (
                <TouchableOpacity
                  key={type}
                  className={`flex-1 py-3 rounded-lg items-center border ${
                    selected
                      ? 'bg-[#B6FF00] border-[#B6FF00]'
                      : 'bg-[#222222] border-[#303030]'
                  }`}
                  onPress={() => setBookingType(type)}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      selected
                        ? 'text-black'
                        : 'text-white'
                    }`}
                  >
                    {type}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Booking Summary */}
          <View className="border-t border-[#303030] mt-5 pt-4">
            <View className="flex-row items-center justify-between">
              <Text className="text-white text-xs font-medium">
                {selectedDuration?.displayLabel || 'Select duration'}
                {selectedSlot ? ` · Ends ${formatTime(endTime)}` : ''}
              </Text>

              <Text className="text-[#B6FF00] text-lg font-bold">
                {selectedSlot ? formatPrice(totalPrice, totalCurrency) : '--'}
              </Text>
            </View>

            <Text className="text-[#A0A0A0] text-[10px] mt-2">
              {cleaningEndTime
                ? `Session ends at ${formatTime(cleaningEndTime)}`
                : 'The backend price is shown for each available time.'}
            </Text>

          </View>

          {/* Continue Button */}
          <TouchableOpacity
            className={`mt-5 h-12 rounded-xl flex-row items-center justify-center ${
              selectedSlotIsValid && selectedPod && selectedDuration && !availabilityLoading
                ? 'bg-[#B6FF00]'
                : 'bg-[#555555]'
            }`}
            onPress={handleContinue}
            disabled={!selectedSlotIsValid || !selectedPod || !selectedDuration || availabilityLoading}
            activeOpacity={0.85}
          >
            <Text className="text-black font-bold text-sm">
              Continue to Payment
            </Text>

            <ChevronRight
              size={19}
              color={BACKGROUND}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
        </View>

        {/* Upcoming Session */}
        <View className="mb-7">
          <Text className="text-white text-lg font-bold mb-4">
            Your next private session
          </Text>

          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4">
            {bookingLoading ? (
              <Text className="text-[#A0A0A0] text-sm">
                Loading your upcoming booking...
              </Text>
            ) : nextBooking ? (
              <>
                <View className="flex-row gap-2 mb-4">
                  {['UPCOMING', 'PAID'].map((badge) => (
                    <View
                      key={badge}
                      className="border border-[#B6FF00] rounded-full px-3 py-1"
                    >
                      <Text className="text-[#B6FF00] text-[9px] font-bold">
                        {badge}
                      </Text>
                    </View>
                  ))}
                </View>

                <Text className="text-white text-base font-bold">
                  {nextBooking.pod_name || 'FitPod Private Fitness Pod'}
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-2">
                  {new Date(nextBooking.start_time).toLocaleDateString('en-US', {
                    weekday: 'short',
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'Asia/Colombo',
                  })}
                  {' · '}
                  {new Date(nextBooking.start_time).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                    timeZone: 'Asia/Colombo',
                  })}
                  {'–'}
                  {new Date(nextBooking.end_time).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                    timeZone: 'Asia/Colombo',
                  })}
                </Text>

                <View className="flex-row justify-between items-center mt-4">
                  <Text className="text-[#A0A0A0] text-xs">
                    {nextBooking.booking_type === 'SOLO'
                      ? 'Individual'
                      : nextBooking.booking_type === 'SHARED'
                        ? 'Group'
                        : nextBooking.booking_type}
                    {' · '}
                    {bookingDuration}
                  </Text>

                  <Text className="text-[#B6FF00] font-bold">
                    Rs. {Number(nextBooking.total_amount).toLocaleString('en-LK')}
                  </Text>
                </View>

                <Text className="text-[#777777] text-[10px] mt-3">
                  Booking ID: {nextBooking.id.slice(0, 8).toUpperCase()}
                </Text>

                <TouchableOpacity
                  className="mt-4 h-11 rounded-lg border border-[#B6FF00] items-center justify-center"
                  onPress={() => goTo('BookingHistory')}
                  activeOpacity={0.85}
                >
                  <Text className="text-[#B6FF00] text-xs font-bold">
                    View Booking
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text className="text-white text-base font-bold">
                  No upcoming bookings
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-2">
                  You don't have any upcoming paid sessions.
                </Text>

                <TouchableOpacity
                  className="mt-4 h-11 rounded-lg border border-[#B6FF00] items-center justify-center"
                  onPress={() => goTo('BookingHistory')}
                  activeOpacity={0.85}
                >
                  <Text className="text-[#B6FF00] text-xs font-bold">
                    View Bookings
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        {/* Cafe */}
        <View className="mb-7">
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-white text-lg font-bold">
              Fuel your next move
            </Text>

            <TouchableOpacity onPress={() => goTo('Cafe')}>
              <Text className="text-[#B6FF00] text-[10px] font-bold">
                VIEW ALL
              </Text>
            </TouchableOpacity>
          </View>

          <View className="flex-row gap-3">
            {displayCafeItems.map((item, index) => (
              <TouchableOpacity
                key={item.id || item.name || index}
                className="flex-1 bg-[#171717] border border-[#303030] rounded-xl p-3"
                onPress={() => goTo('Cafe')}
                activeOpacity={0.9}
              >
                <View className="h-24 rounded-lg bg-[#252525] items-center justify-center mb-3">
                  <Text className="text-4xl">
                    {item.emoji || (index === 0 ? '🥤' : '🥣')}
                  </Text>
                </View>

                <Text
                  className="text-white text-xs font-semibold"
                  numberOfLines={1}
                >
                  {item.name}
                </Text>

                <Text className="text-[#B6FF00] text-xs font-bold mt-2">
                  {item.price}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Customer Support Assistant */}
        <TouchableOpacity
          className="flex-row items-center bg-[#171717] border border-[#303030] rounded-2xl p-4 mb-7"
          onPress={() => goTo('Chatbot')}
          activeOpacity={0.88}
        >
          <View className="w-11 h-11 rounded-full bg-[#252525] items-center justify-center">
            <MessageCircle size={21} color={GREEN} strokeWidth={1.9} />
          </View>

          <View className="flex-1 ml-3 mr-2">
            <Text className="text-white font-bold text-sm">
              Need a hand?
            </Text>

            <Text className="text-[#A0A0A0] text-xs mt-1 leading-5">
              Chat with our FitPod assistant about bookings, payments and more.
            </Text>
          </View>

          <ChevronRight size={20} color={GREEN} />
        </TouchableOpacity>

        {/* Inside FitPod Updates */}
        <View className="mb-6">
          <Text className="text-white text-lg font-bold mb-4">
            Inside FitPod
          </Text>

          {updates?.length ? (
            updates.slice(0, 2).map((item, index) => (
              <View
                className="bg-[#171717] border border-[#303030] rounded-xl p-4 mb-3"
                key={item.id || index}
              >
                <Text className="text-[#B6FF00] text-[9px] font-bold tracking-wider">
                  {index === 0 ? 'WHAT’S NEW · 27 OCT' : 'CAFE UPDATE'}
                </Text>

                <Text className="text-white text-sm font-bold mt-3">
                  {item.title}
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-2 leading-5">
                  {item.description}
                </Text>
              </View>
            ))
          ) : (
            <>
              <View className="bg-[#171717] border border-[#303030] rounded-xl p-4 mb-3">
                <Text className="text-[#B6FF00] text-[9px] font-bold tracking-wider">
                  WHAT’S NEW · 27 OCT
                </Text>

                <Text className="text-white text-sm font-bold mt-3">
                  Your time, down to the minute.
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-2 leading-5">
                  Choose your preferred time slot, invite your friends and make the pod yours.
                </Text>
              </View>

              <View className="bg-[#171717] border border-[#303030] rounded-xl p-4">
                <Text className="text-[#B6FF00] text-[9px] font-bold tracking-wider">
                  CAFE UPDATE
                </Text>

                <Text className="text-white text-sm font-bold mt-3">
                  Meet your post-workout favorites.
                </Text>

                <Text className="text-[#A0A0A0] text-xs mt-2 leading-5">
                  Protein smoothies and fresh energy bowls are now on the menu.
                </Text>
              </View>
            </>
          )}
        </View>

        {/* Backend Status */}
        <Text className="text-[#777777] text-[10px] text-center mb-3">
          Backend: {connectionStatus}
        </Text>

      </ScrollView>
    </SafeAreaView>
  );
};

export default HomeScreen;
