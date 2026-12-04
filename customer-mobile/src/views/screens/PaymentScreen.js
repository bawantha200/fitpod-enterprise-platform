import React, { useState, useCallback, useRef } from 'react';
import Text from '../components/AppText';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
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
  const [paymentMessage, setPaymentMessage] = useState(null);
  const [bookingHoldId, setBookingHoldId] = useState(null);
  const processingRef = useRef(false);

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

  const goToBookingConfirmation = (confirmedBooking, method) => {
    if (confirmedBooking?.payment_status !== 'COMPLETED') return false;
    navigation.navigate('MainTabs', {
      screen: 'BookingConfirmation',
      params: {
        booking: confirmedBooking,
        paymentMethod: confirmedBooking.payment_method || method,
        guestName: booking.guestName,
      },
    });
    return true;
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

  const ensureBookingHold = async () => {
    if (bookingHoldId) {
      let existingBooking = null;
      try {
        const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingHoldId)}`);
        existingBooking = response.data?.data;
      } catch (error) {
        if (error.response?.status !== 404) throw error;
      }
      if (existingBooking?.payment_status === 'COMPLETED') {
        return { booking: existingBooking, alreadyPaid: true };
      }
      const holdExpiry = new Date(existingBooking?.hold_expires_at).getTime();
      if (existingBooking?.status === 'ACTIVE'
        && existingBooking.payment_status === 'PENDING'
        && Number.isFinite(holdExpiry)
        && holdExpiry > Date.now()) {
        return { booking: existingBooking, alreadyPaid: false };
      }
      setBookingHoldId(null);
    }

    const created = await apiClient.post('/bookings', {
      bookingType: bookingType.toLowerCase() === 'group' ? 'SHARED' : 'SOLO',
      startTime: booking.startTime || getBookingStartTime(),
      podId: booking.selectedPodId,
      durationId: booking.durationId,
    });
    const createdBooking = created.data?.data?.booking;
    if (!createdBooking?.id) throw new Error('The booking could not be created.');
    setBookingHoldId(createdBooking.id);
    return { booking: createdBooking, alreadyPaid: false };
  };

  const getConfirmedBooking = async (bookingId, fallbackBooking, payment) => {
    try {
      const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingId)}`);
      const confirmedBooking = response.data?.data;
      if (confirmedBooking?.payment_status === 'COMPLETED') return confirmedBooking;
    } catch (error) {
      // The successful wallet response is authoritative if refreshing details fails.
    }
    return {
      ...fallbackBooking,
      id: bookingId,
      pod_name: fallbackBooking?.pod_name || booking.selectedPod?.name,
      payment_status: 'COMPLETED',
      payment_method: payment?.paymentMethod || payment?.payment_method,
      total_amount: fallbackBooking?.total_amount ?? payment?.amount,
      access_passcode: payment?.passcode || fallbackBooking?.access_passcode,
      passcode_mode: payment?.passcodeStatus || fallbackBooking?.passcode_mode,
    };
  };

  const handleConfirmPayment = async () => {
    if (processingRef.current) return;
    if (!booking.selectedDate || !booking.selectedTime) {
      setPaymentMessage('Booking details are missing. Go back and select a booking date and time.');
      return;
    }
    if (paymentMethod === 'WALLET' && !hasSufficientBalance) {
      setPaymentMessage('Insufficient wallet balance. Top up your wallet or choose PayHere card payment.');
      return;
    }

    processingRef.current = true;
    setLoading(true);
    setPaymentMessage(null);
    let activeBooking = null;
    try {
      const hold = await ensureBookingHold();
      activeBooking = hold.booking;
      const bookingId = activeBooking.id;
      if (hold.alreadyPaid) {
        goToBookingConfirmation(activeBooking, activeBooking.payment_method || paymentMethod);
        return;
      }

      if (paymentMethod === 'WALLET') {
        const paymentResponse = await apiClient.post(`/bookings/${encodeURIComponent(bookingId)}/pay-wallet`);
        const payment = paymentResponse.data?.data;
        if (payment?.status !== 'COMPLETED') {
          setPaymentMessage('Wallet payment was not confirmed. Your booking has not been marked as paid. You can retry while the hold is valid.');
          return;
        }
        const confirmedBooking = await getConfirmedBooking(bookingId, activeBooking, payment);
        if (!goToBookingConfirmation(confirmedBooking, 'WALLET')) {
          setPaymentMessage('Payment could not be verified. Your booking is not confirmed yet. Please retry or check your booking history.');
          return;
        }
        await loadBalance();
        return;
      }

      const result = await startBookingPayHerePayment(bookingId);
      if (result.status === 'cancelled') {
        setPaymentMessage('Payment was cancelled. Your booking has not been paid. Retry payment while the booking hold is valid.');
        return;
      }
      if (result.status === 'failed') {
        setPaymentMessage('Payment failed. Your booking has not been marked as paid. You can retry while the hold is valid.');
        return;
      }
      if (result.status === 'pending') {
        setPaymentMessage('Payment is still being verified by PayHere. Your booking is not confirmed until the server reports completion. Check the status before retrying.');
        return;
      }
      if (result.booking?.payment_status !== 'COMPLETED') {
        setPaymentMessage('Payment is not confirmed. The booking remains unpaid until the server verifies PayHere.');
        return;
      }
      goToBookingConfirmation(result.booking, 'PAYHERE');
    } catch (error) {
      if (activeBooking?.id) {
        try {
          const response = await apiClient.get(`/bookings/${encodeURIComponent(activeBooking.id)}`);
          const confirmedBooking = response.data?.data;
          if (confirmedBooking?.payment_status === 'COMPLETED') {
            goToBookingConfirmation(confirmedBooking, paymentMethod);
            return;
          }
        } catch (verificationError) {
          // Keep the customer on Payment when the server cannot verify completion.
        }
      }
      setPaymentMessage(error.response?.data?.message || error.message || 'Payment failed. Retry while your booking hold is valid.');
    } finally {
      processingRef.current = false;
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

          {paymentMessage && (
            <View className="bg-[#261919] border border-[#663030] rounded-xl p-3 mb-5">
              <Text className="text-red-300 text-xs leading-5">{paymentMessage}</Text>
            </View>
          )}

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
              onPress={() => {
                setPaymentMessage(null);
                selectPaymentMethod('PAYHERE');
              }}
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
              onPress={() => {
                setPaymentMessage(null);
                selectPaymentMethod('WALLET');
              }}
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
                  {paymentMessage ? 'Retry Payment' : 'Confirm Payment'}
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
