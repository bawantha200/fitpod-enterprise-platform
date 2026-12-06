
import React, { useState, useEffect } from 'react';
import Text from '../components/AppText';

import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Image,
  StyleSheet,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';

import {
  Bell,
  Wallet,
  CalendarDays,
  ChevronRight,
  MessageCircle,
  Coffee,
  Salad,
  Dumbbell,
  CheckCircle2,
} from 'lucide-react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import apiClient from '../../services/api/apiClient';
import useHomeViewModel from '../../viewmodels/useHomeViewModel';
import useBookingViewModel from '../../viewmodels/useBookingViewModel';
import CustomCalendar from '../components/CustomCalendar';
import StealthTimePicker from '../components/StealthTimePicker';
import useBookingFlow from '../../viewmodels/useBookingFlow';
import { formatDuration } from '../../utils/formatDuration';
import {
  clearActiveBookingHold,
  getActiveBookingHold,
  hydrateActiveBookingHold,
  markBookingHoldExpired,
} from '../../services/bookingHoldService';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const WHITE = '#FFFFFF';
const MUTED = '#A0A0A0';

const HomeScreen = ({ navigation }) => {
  const [userName, setUserName] = useState('');
  const [banner, setBanner] = useState(null);
  const [nextBooking, setNextBooking] = useState(null);
  const [bookingLoading, setBookingLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const { connectionStatus, cafeItems, updates } = useHomeViewModel();
  const booking = useBookingViewModel();
  const {
    selectedPod, selectedDate, podsLoading, podsError,
    selectedSlot, selectedDuration, bookingType, selectBookingType, totalPrice, totalCurrency,
    endTime, cleaningEndTime, handleDateChange, formatDate, formatTime, refreshAvailability,
  } = booking;
  const { activeHold, activeHoldSeconds, canContinue, creatingHold, continueToPayment, pickerProps } =
    useBookingFlow(navigation, booking, !bookingLoading);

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

      const pendingHold = bookings.find((item) => (
        item.status === 'PENDING'
        && item.payment_status === 'PENDING'
        && item.hold_expires_at
        && new Date(item.hold_expires_at) > new Date(item.server_now)
      ));
      if (pendingHold) {
        hydrateActiveBookingHold(pendingHold);
      } else {
        const localHold = getActiveBookingHold();
        if (localHold) {
          const backendHold = bookings.find((item) => item.id === localHold.id);
          if (!backendHold || backendHold.status !== 'PENDING' || backendHold.payment_status !== 'PENDING') {
            clearActiveBookingHold(localHold.id);
          } else if (new Date(backendHold.hold_expires_at) <= new Date(backendHold.server_now)) {
            markBookingHoldExpired(localHold.id);
          }
        }
      }

      const upcomingBookings = bookings
        .filter((booking) => {
          return (
            booking.status === 'CONFIRMED' &&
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

  // Navigate between screens
  const goTo = (screenName) => {
    if (screenName === 'Home') return;

    if (navigation.getState().routeNames.includes(screenName)) {
      navigation.navigate(screenName);
      return;
    }

    // Search current navigator and parent navigators
    let currentNavigation = navigation;

    while (currentNavigation) {
      const routes =
        currentNavigation.getState?.()?.routeNames || [];

      if (routes.includes(screenName)) {
        currentNavigation.navigate(screenName);
        return;
      }

      currentNavigation = currentNavigation.getParent?.();
    }

    Alert.alert(
      'Screen Not Available',
      `${screenName} screen has not been registered in the navigator yet.`
    );
  };

  const bookingDurationMinutes = nextBooking
  ? Math.round(
      (new Date(nextBooking.end_time) - new Date(nextBooking.start_time)) /
        60000
    )
  : 0;

  const bookingDuration = formatDuration(bookingDurationMinutes);

  // Cafe fallback data
  const fallbackCafeItems = [
    {
      id: 'smoothie',
      name: 'Protein smoothie',
      price: 'Rs. 650',
      icon: 'coffee',
    },
    {
      id: 'bowl',
      name: 'Energy bowl',
      price: 'Rs. 900',
      icon: 'salad',
    },
  ];

  const displayCafeItems = cafeItems?.length
    ? cafeItems.slice(0, 2)
    : fallbackCafeItems;

  const renderCafeIcon = (item, index) => {
    const iconName = item.icon || (index === 0 ? 'coffee' : 'salad');

    if (iconName === 'salad') {
      return <Salad size={34} color={GREEN} strokeWidth={1.6} />;
    }

    return <Coffee size={34} color={GREEN} strokeWidth={1.6} />;
  };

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
            <Text className="text-[28px] font-extrabold tracking-tight text-[#B6FF00]">
                .
              </Text>
              <Text className="text-[28px] font-extrabold tracking-tight text-white">
                FitPod
              </Text>
          </View>

          <View className="flex-row items-center gap-3">

            {/* Notifications */}
            <TouchableOpacity
              className="w-10 h-10 rounded-full bg-[#171717] items-center justify-center border border-[#303030]"
              accessibilityLabel="Wallet"
              onPress={() => goTo('Wallet')}
            >
              <Wallet size={21} color={WHITE} strokeWidth={1.8} />
            </TouchableOpacity>

            {/* Profile */}
            <TouchableOpacity
              className="w-10 h-10 rounded-full bg-[#171717] items-center justify-center border border-[#303030]"
              accessibilityLabel="Notifications"
              onPress={() =>
                console.log('Notifications coming soon')
              }
            >
              <Bell size={21} color={WHITE} strokeWidth={1.8} />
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

        {activeHold && activeHoldSeconds > 0 && (
          <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4 mb-5">
            <View className="flex-row items-center justify-between">
              <Text className="text-[#B6FF00] text-[10px] font-bold tracking-widest">PENDING RESERVATION</Text>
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
            <TouchableOpacity
              className="bg-[#B6FF00] rounded-xl py-3 mt-4 items-center"
              onPress={() => continueToPayment({ resumeOnly: true })}
              disabled={creatingHold}
            >
              <Text className="text-black text-sm font-bold">{activeHold.booking_type === 'SHARED' ? 'View Group Booking' : 'Continue to Payment'}</Text>
            </TouchableOpacity>
          </View>
        )}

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

          <View className="flex-row items-center">
            <Dumbbell size={19} color={GREEN} />

            <Text className="text-white text-lg font-bold ml-2">
              {pod?.name || 'FitPod Private Fitness Pod'}
            </Text>
          </View>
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

            <CalendarDays
              size={19}
              color={GREEN}
              strokeWidth={1.8}
            />

          </View>

          {/* Booking date shortcut */}
          <View>
            <View className="w-full">
              <Text className="text-[#A0A0A0] text-xs mb-2">
                Date
              </Text>

              <TouchableOpacity
                className="h-12 bg-[#222222] border border-[#303030] rounded-xl px-3 flex-row items-center justify-between"
                onPress={() => {
                  setShowCalendar(!showCalendar);
                }}
              >
                <Text className="text-white text-xs">
                  {formatDate(selectedDate)}
                </Text>

                <CalendarDays size={16} color={MUTED} />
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
                }}
              />
            </View>
          )}

          <View className="mt-5 rounded-xl bg-black px-3 pt-3">
            <StealthTimePicker {...pickerProps} />
          </View>

          <View className="flex-row gap-2 mt-4">

            {['Individual', 'Group'].map((type) => {
              const selected = bookingType === type;
              return (
                <TouchableOpacity
                  key={type}
                  className={`flex-1 py-3 rounded-lg items-center border ${
                    selected ? 'bg-[#B6FF00] border-[#B6FF00]' : 'bg-[#222222] border-[#303030]'
                  }`}
                  onPress={() => selectBookingType(type)}
                >
                  <Text className={`text-xs font-semibold ${selected ? 'text-black' : 'text-white'}`}>{type}</Text>
                </TouchableOpacity>
              );
            })}

          </View>

          <View className="border-t border-[#303030] mt-5 pt-4">
            <View className="flex-row items-center justify-between gap-3">
              <Text className="min-w-0 flex-1 text-white text-xs font-medium">
                {selectedSlot ? `${formatDuration(selectedDuration?.durationMinutes)} · Ends ${formatTime(endTime)}` : 'Select an available time'}
              </Text>
              <Text className="max-w-[50%] text-right text-[#B6FF00] text-lg font-bold">
                {selectedSlot ? `${totalCurrency} ${Number(totalPrice).toLocaleString('en-LK')}` : '--'}
              </Text>

            </View>
            <Text className="text-[#A0A0A0] text-[10px] mt-2">
              {cleaningEndTime ? `Session ends at ${formatTime(cleaningEndTime)}` : 'The backend price is shown for each available time.'}
            </Text>
          </View>

          <TouchableOpacity
            className={`mt-5 h-12 rounded-xl flex-row items-center justify-center ${canContinue ? 'bg-[#B6FF00]' : 'bg-[#555555]'}`}
            onPress={() => continueToPayment()}
            disabled={!canContinue}
            activeOpacity={0.85}
          >
            {creatingHold && <ActivityIndicator color={BACKGROUND} style={{ marginRight: 8 }} />}
            <Text className="text-black text-sm font-bold">
              {creatingHold ? 'Checking reservation...' : bookingType === 'Group' ? 'Invite Friends' : 'Continue to Payment'}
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

                <View className="flex-row justify-between items-center gap-3 mt-4">
                  <Text className="min-w-0 flex-1 text-[#A0A0A0] text-xs">
                    {nextBooking.booking_type === 'SOLO'
                      ? 'Individual'
                      : nextBooking.booking_type === 'SHARED'
                        ? 'Group'
                        : nextBooking.booking_type}
                    {bookingDuration ? ` · ${bookingDuration}` : ''}
                  </Text>

                  <Text className="max-w-[50%] text-right text-[#B6FF00] font-bold">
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
                  {renderCafeIcon(item, index)}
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

        {/* Customer Support */}
        <TouchableOpacity
          className="flex-row items-center bg-[#171717] border border-[#303030] rounded-2xl p-4 mb-7"
          onPress={() => goTo('Chatbot')}
          activeOpacity={0.88}
        >

          <View className="w-11 h-11 rounded-full bg-[#252525] items-center justify-center">
            <MessageCircle
              size={21}
              color={GREEN}
              strokeWidth={1.9}
            />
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
        <View className="flex-row items-center justify-center mb-3">

          <View
            className={`w-2 h-2 rounded-full mr-2 ${
              connectionStatus === 'connected'
                ? 'bg-[#B6FF00]'
                : 'bg-red-500'
            }`}
          />

          <Text className="text-[#777777] text-[10px]">
            Backend: {connectionStatus}
          </Text>

        </View>

      </ScrollView>
    </SafeAreaView>
  );
};

export default HomeScreen;
