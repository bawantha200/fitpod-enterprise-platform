import React, { useState, useCallback } from 'react';
import Text from '../components/AppText';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  ActivityIndicator,
} from 'react-native';

import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';

import {
  ArrowLeft,
  CreditCard,
  Wallet,
  CalendarDays,
  Clock,
  CheckCircle2,
} from 'lucide-react-native';

import usePaymentViewModel from '../../viewmodels/usePaymentViewModel';
import { startBookingPayHerePayment } from '../../services/bookingPayhereService';
import { getWalletBalance } from '../../services/walletService';
import apiClient from '../../services/api/apiClient';

const GREEN = '#B6FF00';
const WHITE = '#FFFFFF';
const GREY = '#999999';

const PaymentScreen = ({ navigation, route }) => {
  const insets = useSafeAreaInsets();
  const {
    booking,
    paymentMethod,
    totalPrice,
    duration,
    hourlyRate,
    endTime,
    formattedDate,
    selectPaymentMethod,
  } = usePaymentViewModel(route?.params || {});

  const [loading, setLoading] = useState(false);

  // Wallet balance from backend
  const [walletBalance, setWalletBalance] = useState(0);
  const [balanceLoading, setBalanceLoading] = useState(true);

  const loadBalance = useCallback(async () => {
    try {
      setBalanceLoading(true);
      const balance = await getWalletBalance();
      setWalletBalance(balance);
    } catch (error) {
      console.warn('Wallet balance error:', error.message);
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  // Screen ekata enna hama welawema refresh wenawa
  useFocusEffect(
    useCallback(() => {
      loadBalance();
    }, [loadBalance])
  );

  const hasSufficientBalance = walletBalance >= totalPrice;
  const remainingBalance = walletBalance - totalPrice;

  const canConfirmPayment =
    paymentMethod === 'WALLET'
      ? hasSufficientBalance && !balanceLoading
      : true;

  const podName =
    booking.selectedPod?.name || 'FitPod Private Fitness Pod';

  const bookingType = booking.bookingType || 'Individual';

  const selectedTime = booking.selectedTime || '--:--';

  const goToAccessPass = (method, paidBooking = {}) => {
    navigation.navigate('AccessPass', {
      bookingId: paidBooking.bookingId || booking.bookingId || '--',
      guestName: booking.guestName,
      validOn: formattedDate,
      accessTime: `${selectedTime}–${endTime}`,
      duration: `${duration} ${duration === 1 ? 'hour' : 'hours'} · ${bookingType}`,
      status: paidBooking.status || 'COMPLETED',
      paymentMethod: method,
      amount: paidBooking.amount || totalPrice,
      otp: paidBooking.passcode || '',
      passcodeStatus: paidBooking.passcodeStatus || 'PENDING',
    });
  };

  const getBookingStartTime = () => {
    const [day, month, year] = booking.selectedDate.split('/').map(Number);
    const match = booking.selectedTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) throw new Error('Please select a valid booking time.');
    let hour = Number(match[1]);
    if (match[3].toUpperCase() === 'PM' && hour !== 12) hour += 12;
    if (match[3].toUpperCase() === 'AM' && hour === 12) hour = 0;
    const start = new Date(year, month - 1, day, hour, Number(match[2]));
    return start.toISOString();
  };

  const handleConfirmPayment = async () => {
    if (loading) return;

    if (!booking.selectedDate || !booking.selectedTime) {
      Alert.alert(
        'Booking Details Missing',
        'Please go back and select your booking date and time.'
      );
      return;
    }

    // Wallet -> Access Pass
    if (paymentMethod === 'WALLET') {
      if (!hasSufficientBalance) {
        Alert.alert(
          'Insufficient Wallet Balance',
          'Please top up your wallet or select PayHere Card Payment.'
        );
        return;
      }

      try {
        setLoading(true);
        const created = await apiClient.post('/bookings', {
          bookingType: bookingType.toLowerCase() === 'group' ? 'SHARED' : 'SOLO',
          startTime: booking.startTime || getBookingStartTime(),
          podId: booking.selectedPodId,
          durationId: booking.durationId,
        });
        const bookingId = created.data?.data?.booking?.id;
        if (!bookingId) throw new Error('The booking could not be created.');

        const payment = await apiClient.post(`/bookings/${bookingId}/pay-wallet`);
        goToAccessPass('WALLET', payment.data.data);
        await loadBalance();
      } catch (error) {
        Alert.alert('Booking failed', error.response?.data?.message || error.message);
      } finally {
        setLoading(false);
      }
      return;
    }

    // PayHere card -> charge this booking directly.
    try {
      setLoading(true);
      const created = await apiClient.post('/bookings', {
        bookingType: bookingType.toLowerCase() === 'group' ? 'SHARED' : 'SOLO',
        startTime: booking.startTime || getBookingStartTime(),
        podId: booking.selectedPodId,
        durationId: booking.durationId,
      });
      const bookingId = created.data?.data?.booking?.id;
      if (!bookingId) throw new Error('The booking could not be created.');

      const result = await startBookingPayHerePayment(bookingId);
      if (result.status === 'cancelled') {
        Alert.alert('Payment cancelled', 'Your booking has not been paid.');
        return;
      }
      if (result.status === 'failed') {
        Alert.alert('Payment failed', 'Your booking has not been marked as paid. Please try again.');
        return;
      }
      if (result.status === 'pending') {
        Alert.alert(
          'Payment processing',
          'PayHere returned from checkout, but the server has not confirmed payment yet. Check your booking history before trying again.'
        );
        return;
      }
      const paidBooking = result.booking;
      if (paidBooking?.payment_status !== 'COMPLETED') {
        Alert.alert('Payment not confirmed', 'The booking remains unpaid until the server verifies the PayHere notification.');
        return;
      }
      goToAccessPass('PAYHERE', {
        bookingId: paidBooking.id,
        status: paidBooking.payment_status,
        amount: paidBooking.total_amount,
        passcode: paidBooking.access_passcode,
        passcodeStatus: paidBooking.passcode_mode,
      });
    } catch (error) {
      Alert.alert('Booking payment failed', error.response?.data?.message || error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: '#000000' }}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle="light-content" backgroundColor="#000000" />

      <View className="flex-1 bg-black">

        {/* Header */}
        <View className="flex-row items-center justify-between px-5 py-4 border-b border-[#252525]">

          <TouchableOpacity
            className="w-10 h-10 rounded-full bg-[#1C1C1C] items-center justify-center"
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
          >
            <ArrowLeft size={23} color={WHITE} />
          </TouchableOpacity>

          <View className="flex-1 items-center">
            <Text className="text-white text-lg font-bold">
              Payments
            </Text>
          </View>

          <Text className="text-[#B6FF00] text-base font-extrabold">
            .FitPod
          </Text>
        </View>

        <ScrollView
          style={{ flex: 1, backgroundColor: '#000000' }}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 22,
            paddingBottom: 20,
          }}
          showsVerticalScrollIndicator={false}
        >

          <Text className="text-white text-3xl font-extrabold mb-2">
            One step to your space.
          </Text>

          <Text className="text-[#999999] text-sm leading-6 mb-7">
            Review your booking and choose how you want to pay.
          </Text>

          {/* Booking Summary */}
          <View className="mb-7">

            <Text className="text-white text-xs font-bold tracking-widest mb-4">
              BOOKING SUMMARY
            </Text>

            <View className="bg-[#151515] border border-[#303030] rounded-2xl p-4">

              {/* Pod Information */}
              <View className="flex-row items-center mb-4">

                <View className="w-12 h-12 rounded-xl bg-[#252525] items-center justify-center mr-3">
                  <Text className="text-[#B6FF00] text-base font-extrabold">
                    FP
                  </Text>
                </View>

                <View className="flex-1">
                  <Text className="text-white text-base font-bold">
                    {podName}
                  </Text>

                  <Text className="text-[#999999] text-xs mt-1">
                    {bookingType} · {duration} {duration === 1 ? 'hour' : 'hours'}
                  </Text>
                </View>

              </View>

              <View className="h-px bg-[#303030] mb-4" />

              {/* Date */}
              <View className="flex-row items-center justify-between mb-4">

                <View className="flex-row items-center">
                  <CalendarDays size={17} color={GREY} />
                  <Text className="text-[#999999] text-sm ml-2">
                    Date
                  </Text>
                </View>

                <Text className="text-white text-sm font-semibold">
                  {formattedDate}
                </Text>

              </View>

              {/* Time */}
              <View className="flex-row items-center justify-between mb-4">

                <View className="flex-row items-center">
                  <Clock size={17} color={GREY} />
                  <Text className="text-[#999999] text-sm ml-2">
                    Time
                  </Text>
                </View>

                <Text className="text-white text-sm font-semibold">
                  {selectedTime} – {endTime}
                </Text>

              </View>

              <View className="h-px bg-[#303030] mb-4" />

              {/* Price */}
              <View className="flex-row items-center justify-between mb-4">

                <Text className="text-[#999999] text-sm">
                  {duration} {duration === 1 ? 'hour' : 'hours'} × Rs. {hourlyRate.toLocaleString('en-LK')}
                </Text>

                <Text className="text-white text-sm font-semibold">
                  Rs. {totalPrice.toLocaleString('en-LK')}
                </Text>

              </View>

              {/* Total */}
              <View className="flex-row items-center justify-between">
                <Text className="text-white text-sm font-bold tracking-widest">
                  TOTAL
                </Text>

                <Text className="text-[#B6FF00] text-xl font-extrabold">
                  Rs. {totalPrice.toLocaleString('en-LK')}
                </Text>
              </View>

            </View>
          </View>

          {/* Payment Methods */}
          <View className="mb-7">

            <Text className="text-white text-xs font-bold tracking-widest mb-4">
              PAYMENT METHOD
            </Text>

            {/* PayHere */}
            <TouchableOpacity
              className={`flex-row items-center border rounded-2xl p-4 mb-3 ${
                paymentMethod === 'PAYHERE'
                  ? 'border-[#B6FF00] bg-[#191F0C]'
                  : 'border-[#303030] bg-[#151515]'
              }`}
              onPress={() => selectPaymentMethod('PAYHERE')}
              activeOpacity={0.8}
            >

              <View className="w-11 h-11 rounded-xl bg-[#252525] items-center justify-center mr-3">
                <CreditCard size={22} color={WHITE} />
              </View>

              <View className="flex-1">
                <Text className="text-white text-sm font-bold">
                  PayHere Card Payment
                </Text>

                <Text className="text-[#999999] text-xs mt-1">
                  Pay securely by debit or credit card
                </Text>
              </View>

              <View className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                paymentMethod === 'PAYHERE'
                  ? 'border-[#B6FF00]'
                  : 'border-[#777777]'
              }`}>
                {paymentMethod === 'PAYHERE' && (
                  <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00]" />
                )}
              </View>

            </TouchableOpacity>

            {/* Wallet */}
            <TouchableOpacity
              className={`flex-row items-center border rounded-2xl p-4 ${
                paymentMethod === 'WALLET'
                  ? 'border-[#B6FF00] bg-[#191F0C]'
                  : 'border-[#303030] bg-[#151515]'
              }`}
              onPress={() => selectPaymentMethod('WALLET')}
              activeOpacity={0.8}
            >

              <View className="w-11 h-11 rounded-xl bg-[#252525] items-center justify-center mr-3">
                <Wallet size={22} color={GREEN} />
              </View>

              <View className="flex-1">
                <Text className="text-white text-sm font-bold">
                  In-App Wallet
                </Text>

                <Text className="text-[#999999] text-xs mt-1">
                  {balanceLoading
                    ? 'Loading balance...'
                    : `Balance: Rs. ${walletBalance.toLocaleString('en-LK')}`}
                </Text>

                {!balanceLoading && !hasSufficientBalance && (
                  <Text className="text-red-400 text-xs mt-2">
                    Insufficient balance
                  </Text>
                )}
              </View>

              <View className={`w-5 h-5 rounded-full border-2 items-center justify-center ${
                paymentMethod === 'WALLET'
                  ? 'border-[#B6FF00]'
                  : 'border-[#777777]'
              }`}>
                {paymentMethod === 'WALLET' && (
                  <View className="w-2.5 h-2.5 rounded-full bg-[#B6FF00]" />
                )}
              </View>

            </TouchableOpacity>

            {/* Remaining Balance */}
            {paymentMethod === 'WALLET' && !balanceLoading && hasSufficientBalance && (
              <View className="bg-[#151515] border border-[#303030] rounded-xl p-4 mt-3">

                <Text className="text-[#999999] text-xs mb-2">
                  Wallet balance after payment
                </Text>

                <Text className="text-[#B6FF00] text-lg font-extrabold">
                  Rs. {remainingBalance.toLocaleString('en-LK')}
                </Text>

              </View>
            )}

          </View>

          {/* Booking Hold Information */}
          <View className="flex-row bg-[#151515] border border-[#303030] rounded-2xl p-4 mb-3">

            <View className="w-10 h-10 rounded-xl bg-[#252525] items-center justify-center mr-3">
              <Clock size={19} color={GREEN} />
            </View>

            <View className="flex-1">
              <Text className="text-white text-sm font-bold mb-2">
                Temporary booking hold
              </Text>

              <Text className="text-[#999999] text-xs leading-5">
                Your selected time will be held for 5 minutes after the
                booking service confirms the temporary reservation.
              </Text>
            </View>

          </View>

        </ScrollView>

        {/* Bottom Confirm Button */}
        <View
          style={{
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: insets.bottom + 8,
            backgroundColor: '#000000',
            borderTopWidth: 1,
            borderTopColor: '#303030',
          }}
        >

          <TouchableOpacity
            className={`h-14 rounded-xl flex-row items-center justify-center ${
              canConfirmPayment && !loading ? 'bg-[#B6FF00]' : 'bg-[#555555]'
            }`}
            onPress={handleConfirmPayment}
            activeOpacity={0.85}
            disabled={!canConfirmPayment || loading}
          >
            {loading ? (
              <ActivityIndicator color="#000000" />
            ) : (
              <>
                <Text className="text-black text-sm font-extrabold mr-2">
                  Confirm Payment
                </Text>

                <CheckCircle2 size={20} color="#000000" />
              </>
            )}
          </TouchableOpacity>

          <Text className="text-[#777777] text-[10px] text-center leading-4 mt-3">
            Only the pod rental is included. Cafe items are not included
            in this payment.
          </Text>

        </View>

      </View>
    </SafeAreaView>
  );
};

export default PaymentScreen;
