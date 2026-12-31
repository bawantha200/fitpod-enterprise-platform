import { getAccessPassStatus } from '../../utils/accessPassStatus';
import React from 'react';
import { ScrollView, StatusBar, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, CalendarDays, CheckCircle2, Clock, CreditCard, Dumbbell } from 'lucide-react-native';
import Text from '../components/AppText';

const GREEN = '#B6FF00';
const TIME_ZONE = 'Asia/Colombo';

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleDateString('en-GB', {
    timeZone: TIME_ZONE,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const formatTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return date.toLocaleTimeString('en-US', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const formatDuration = (start, end) => {
  const minutes = Math.round((new Date(end) - new Date(start)) / 60000);
  if (!Number.isFinite(minutes) || minutes <= 0) return 'Duration unavailable';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (remainder === 30) return `${hours + 0.5} hours`;
  return [hours ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : null,
    remainder ? `${remainder} minutes` : null].filter(Boolean).join(' ');
};

const DetailRow = ({ icon: Icon, label, value, last = false }) => (
  <View className={`flex-row items-center justify-between py-3 ${last ? '' : 'border-b border-[#303030]'}`}>
    <View className="flex-row items-center">
      {Icon ? <Icon size={16} color="#A0A0A0" /> : null}
      <Text className={`text-[#A0A0A0] text-xs ${Icon ? 'ml-2' : ''}`}>{label}</Text>
    </View>
    <Text className="text-white text-xs font-semibold text-right flex-1 ml-3">{value}</Text>
  </View>
);

const BookingConfirmationScreen = ({ navigation, route }) => {
  const { booking = {}, paymentMethod } = route?.params || {};
  const startTime = booking.start_time;
  const endTime = booking.end_time;
  const bookingType = booking.booking_type === 'SHARED'
    ? 'Group'
    : booking.booking_type === 'SOLO' ? 'Individual' : 'Booking type unavailable';
  const confirmedPaymentMethod = booking.payment_method || paymentMethod || 'Payment method unavailable';
  const rentalAmount = booking.total_amount == null
    || String(booking.total_amount).trim() === ''
    || !Number.isFinite(Number(booking.total_amount))
    ? null
    : Number(booking.total_amount);
  const amountLabel = rentalAmount == null
    ? 'Amount unavailable'
    : `Rs. ${rentalAmount.toLocaleString('en-LK')}`;

  const continueToAccessPass = () => {
    navigation.navigate('AccessPass', {
      bookingId: booking.id,
      guestName: route?.params?.guestName || 'Guest',
      validOn: formatDate(startTime),
      accessTime: `${formatTime(startTime)}–${formatTime(endTime)}`,
      duration: `${formatDuration(startTime, endTime)} · ${bookingType}`,
      status: getAccessPassStatus(booking),
      paymentMethod: confirmedPaymentMethod,
      amount: booking.total_amount,
      otp: booking.access_passcode || '',
      passcodeStatus: booking.passcode_mode || booking.access_passcode_status || 'PENDING',
    });
  };

  return (
    <SafeAreaView
      className="flex-1"
      style={{ flex: 1, backgroundColor: '#000000' }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle="light-content" backgroundColor="#000000" />
      <View className="relative flex-row items-center justify-end px-5 py-3 border-b border-[#303030]">
        <Text className="absolute left-0 right-0 text-center text-white text-sm font-bold">
          Booking confirmed
        </Text>
        <Text className="text-[#B6FF00] text-sm font-extrabold">.FitPod</Text>
      </View>
      <ScrollView
        style={{ backgroundColor: '#000000' }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 25, paddingBottom: 30 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="items-center mb-7">
          <View className="w-[88px] h-[88px] rounded-full bg-[#B6FF00] items-center justify-center">
            <CheckCircle2 size={48} color="#000000" strokeWidth={2.4} />
          </View>
          <View className="mt-5 rounded-full border border-[#B6FF00] px-3 py-1.5">
            <Text className="text-[#B6FF00] text-[9px] font-bold tracking-[2px]">
              PAYMENT SUCCESSFUL
            </Text>
          </View>
          <Text className="text-white text-[27px] font-extrabold text-center mt-3">
            The pod is yours.
          </Text>
          <Text className="text-[#A0A0A0] text-sm text-center leading-5 mt-2 px-3">
            Your payment is confirmed and your FitPod session is reserved.
          </Text>
        </View>

        <View className="bg-[#171717] border border-[#303030] rounded-2xl p-4">
          <View className="flex-row items-center mb-4">
            <View className="w-10 h-10 rounded-xl bg-[#303030] items-center justify-center mr-3">
              <Dumbbell size={19} color={GREEN} />
            </View>
            <View className="flex-1">
              <Text className="text-[#A0A0A0] text-[9px] font-bold tracking-widest">
                FITPOD PRIVATE FITNESS POD
              </Text>
              <Text className="text-white text-sm font-bold mt-1">
                {booking.pod_name || booking.selectedPod?.name || 'Pod details unavailable'}
              </Text>
            </View>
          </View>
          <View className="bg-[#000000] rounded-xl px-3 py-1.5 self-start mb-2">
            <Text className="text-[#A0A0A0] text-[9px] font-semibold">
              BOOKING REF  ·  {booking.id || 'Unavailable'}
            </Text>
          </View>

          <DetailRow icon={CalendarDays} label="Date" value={formatDate(startTime)} />
          <DetailRow icon={Clock} label="Access time" value={`${formatTime(startTime)}–${formatTime(endTime)}`} />
          <DetailRow icon={Dumbbell} label="Duration · Type" value={`${formatDuration(startTime, endTime)} · ${bookingType}`} last />

          <View className="border-t border-[#303030] mt-2 pt-4">
            <Text className="text-[#B6FF00] text-[10px] font-bold tracking-widest mb-1">
              INVOICE · PAID
            </Text>
            <DetailRow label="Pod rental" value={amountLabel} />
            <DetailRow icon={CreditCard} label="Payment method" value={confirmedPaymentMethod} last />
            <View className="border-t border-[#303030] mt-2 pt-4 flex-row justify-between items-center">
              <Text className="text-white text-sm font-bold">Total paid</Text>
              <Text className="text-[#B6FF00] text-xl font-extrabold">{amountLabel}</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          className="h-14 rounded-xl bg-[#B6FF00] flex-row items-center justify-center mt-7"
          onPress={continueToAccessPass}
          activeOpacity={0.85}
        >
          <Text className="text-black text-sm font-extrabold mr-2">View Access Pass</Text>
          <ArrowRight size={20} color="#000000" strokeWidth={2.4} />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
};

export default BookingConfirmationScreen;
