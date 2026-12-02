import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Ticket,
} from 'lucide-react-native';
import Text from '../components/AppText';
import apiClient from '../../services/api/apiClient';

const GREEN = '#B6FF00';
const BACKGROUND = '#000000';
const WHITE = '#FFFFFF';
const MUTED = '#A0A0A0';

const formatTime = (value) =>
  new Date(value).toLocaleTimeString('en-LK', {
    hour: '2-digit',
    minute: '2-digit',
  });

const statusStyle = (status) => {
  switch (status) {
    case 'COMPLETED':
      return { box: 'bg-[#B6FF00]/10', text: 'text-[#B6FF00]' };
    case 'PENDING':
      return { box: 'bg-yellow-500/10', text: 'text-yellow-300' };
    case 'FAILED':
    case 'CANCELLED':
      return { box: 'bg-red-500/10', text: 'text-red-300' };
    default:
      return { box: 'bg-[#262626]', text: 'text-gray-300' };
  }
};

const MyBookingsScreen = ({ navigation }) => {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/bookings/mine');
      setBookings(response.data?.data?.bookings || []);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load bookings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadBookings();
    }, [loadBookings])
  );

  const openPass = (booking) => {
    navigation.navigate('AccessPass', {
      bookingId: booking.id,
      guestName: 'FitPod member',
      otp: booking.access_passcode || '',
      passcodeStatus: booking.passcode_mode || 'DEMO_ONLY',
      validOn: new Date(booking.start_time).toLocaleDateString('en-LK'),
      accessTime: `${formatTime(booking.start_time)} – ${formatTime(booking.end_time)}`,
      duration: booking.booking_type,
      status: booking.payment_status,
    });
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: BACKGROUND }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle="light-content" backgroundColor={BACKGROUND} />

      <View className="flex-1 bg-black">
        <ScrollView
          style={{ flex: 1, backgroundColor: BACKGROUND }}
          contentContainerStyle={{ paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View className="flex-row items-center justify-between px-6 pt-4">
            <TouchableOpacity
              className="h-10 w-10 items-center justify-center rounded-full bg-[#1A1A1A]"
              onPress={() => navigation.goBack()}
              activeOpacity={0.85}
            >
              <ArrowLeft size={21} color={WHITE} strokeWidth={1.8} />
            </TouchableOpacity>

            <View className="flex-row items-center">
              <Text className="text-[28px] font-extrabold tracking-tight text-white">
                FitPod
              </Text>
              <View className="ml-1.5 h-2 w-2 rounded-full bg-[#B6FF00]" />
            </View>

            {/* spacer to keep the logo centered */}
            <View className="h-10 w-10" />
          </View>

          {/* Greeting */}
          <View className="px-6 pb-6 pt-9">
            <Text className="text-[32px] font-extrabold text-white">
              My bookings.
            </Text>
            <Text className="mt-2 text-sm text-gray-400">
              Your sessions and access passes in one place.
            </Text>
          </View>

          {/* Loading */}
          {loading ? (
            <View className="items-center py-10">
              <ActivityIndicator color={GREEN} />
            </View>
          ) : null}

          {/* Error */}
          {error ? (
            <View className="mx-6 mb-4 flex-row items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3">
              <Text className="mr-3 flex-1 text-xs text-red-200">{error}</Text>
              <TouchableOpacity onPress={loadBookings}>
                <Text className="text-xs font-bold text-white">Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Empty */}
          {!loading && !error && bookings.length === 0 ? (
            <View className="mx-6 items-center rounded-[20px] border border-[#262626] bg-[#111111] px-6 py-10">
              <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-[#B6FF00]/10">
                <Ticket size={24} color={GREEN} strokeWidth={1.8} />
              </View>
              <Text className="text-base font-bold text-white">
                No bookings yet
              </Text>
              <Text className="mt-1 text-center text-xs text-gray-500">
                Book a pod and your access pass will show up here.
              </Text>
            </View>
          ) : null}

          {/* Bookings */}
          {bookings.map((booking) => {
            const isPaid = booking.payment_status === 'COMPLETED';
            const pill = statusStyle(booking.payment_status);

            return (
              <TouchableOpacity
                key={booking.id}
                className="mx-6 mb-3 rounded-[20px] border border-[#262626] bg-[#111111] p-4"
                disabled={!isPaid}
                activeOpacity={0.85}
                onPress={() => openPass(booking)}
              >
                <View className="flex-row items-center">
                  <View
                    className={`mr-3 h-11 w-11 items-center justify-center rounded-full ${
                      isPaid ? 'bg-[#B6FF00]/10' : 'bg-[#262626]'
                    }`}
                  >
                    <CalendarDays
                      size={18}
                      color={isPaid ? GREEN : WHITE}
                      strokeWidth={1.8}
                    />
                  </View>

                  <View className="flex-1">
                    <Text className="text-sm font-bold text-white">
                      {booking.pod_name || 'Fitness Pod'}
                    </Text>
                    <Text className="mt-1 text-xs text-gray-500">
                      {new Date(booking.start_time).toLocaleString('en-LK')}
                    </Text>
                  </View>

                  <View className={`rounded-full px-3 py-1 ${pill.box}`}>
                    <Text className={`text-[11px] font-bold ${pill.text}`}>
                      {booking.payment_status}
                    </Text>
                  </View>
                </View>

                {isPaid ? (
                  <>
                    <View className="my-4 h-px bg-[#292929]" />
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs text-gray-500">
                        {formatTime(booking.start_time)} –{' '}
                        {formatTime(booking.end_time)}
                      </Text>
                      <View className="flex-row items-center">
                        <Text className="mr-1 text-xs font-semibold text-[#B6FF00]">
                          View access pass
                        </Text>
                        <ChevronRight size={14} color={GREEN} strokeWidth={2} />
                      </View>
                    </View>
                  </>
                ) : null}
              </TouchableOpacity>
            );
          })}

          <Text className="mx-6 mt-3 text-center text-xs leading-5 text-gray-500">
            Access passes unlock once your payment is confirmed.
          </Text>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
};

export default MyBookingsScreen;