import React, { useState, useCallback, useRef, useEffect } from 'react';
import Text from '../components/AppText';
import {
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  AppState,
  Alert,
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
  XCircle,
} from 'lucide-react-native';

import usePaymentViewModel from '../../viewmodels/usePaymentViewModel';
import { startBookingPayHerePayment } from '../../services/bookingPayhereService';
import { getWalletBalance } from '../../services/walletService';
import apiClient from '../../services/api/apiClient';
import {
  clearActiveBookingHold,
  markBookingHoldExpired,
  setActiveBookingHold,
} from '../../services/bookingHoldService';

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
  const [cancelling, setCancelling] = useState(false);
  const cancellingRef = useRef(false);
  const bookingHold = route?.params?.bookingHold;
  const bookingHoldId = bookingHold?.id;
  const holdExpiresAtMs = new Date(bookingHold?.hold_expires_at).getTime();
  const serverClockOffsetMs = useRef(
    Number.isFinite(new Date(bookingHold?.server_now).getTime())
      ? new Date(bookingHold.server_now).getTime() - (bookingHold.client_received_at || Date.now())
      : 0
  ).current;
  const [remainingSeconds, setRemainingSeconds] = useState(() => (
    Number.isFinite(holdExpiresAtMs)
      ? Math.max(0, Math.ceil((holdExpiresAtMs - (Date.now() + serverClockOffsetMs)) / 1000))
      : 0
  ));
  const remainingSecondsRef = useRef(remainingSeconds);
  const [holdState, setHoldState] = useState(bookingHoldId ? 'active' : 'missing');
  const [payHereOrderId, setPayHereOrderId] = useState(bookingHold?.payHereOrderId || null);
  const expiryCheckRef = useRef(false);
  const processingRef = useRef(false);
  const holdCreatedAtMs = new Date(bookingHold?.created_at).getTime();
  const holdDurationSeconds = Number.isFinite(holdCreatedAtMs) && Number.isFinite(holdExpiresAtMs)
    ? Math.max(1, (holdExpiresAtMs - holdCreatedAtMs) / 1000)
    : Math.max(1, remainingSeconds);

  useEffect(() => {
    if (bookingHold) setActiveBookingHold(bookingHold);
  }, [bookingHold]);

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
    holdState === 'active' && remainingSeconds > 0 && (paymentMethod === 'WALLET'
      ? hasSufficientBalance && !balanceLoading
      : true);

  const refreshHoldCountdown = useCallback(() => {
    const next = Number.isFinite(holdExpiresAtMs)
      ? Math.max(0, Math.ceil((holdExpiresAtMs - (Date.now() + serverClockOffsetMs)) / 1000))
      : 0;
    setRemainingSeconds(next);
    remainingSecondsRef.current = next;
    return next;
  }, [holdExpiresAtMs, serverClockOffsetMs]);

  useEffect(() => {
    refreshHoldCountdown();
    const timer = setInterval(refreshHoldCountdown, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshHoldCountdown();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [refreshHoldCountdown]);

  const verifyExpiredHold = useCallback(async () => {
    if (expiryCheckRef.current || holdState === 'expired' || remainingSeconds > 0 || !bookingHoldId) return;
    expiryCheckRef.current = true;
    try {
      if (payHereOrderId) {
        const paymentStatusResponse = await apiClient.get(
          `/bookings/${encodeURIComponent(bookingHoldId)}/payhere-status`,
          { params: { orderId: payHereOrderId } }
        );
        const status = paymentStatusResponse.data?.data?.status;
        if (status === 'SUCCESS') {
          const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingHoldId)}`);
          if (goToBookingConfirmation(response.data?.data, 'PAYHERE')) return;
          markBookingHoldExpired(bookingHoldId);
          setHoldState('expired');
          setPaymentMessage('PayHere reported a successful payment after this reservation expired. The booking is not confirmed; the payment has been recorded for review.');
          return;
        }
        if (status === 'PENDING') {
          const bookingResponse = await apiClient.get(`/bookings/${encodeURIComponent(bookingHoldId)}`);
          const current = bookingResponse.data?.data;
          if (current?.payment_status === 'COMPLETED') {
            goToBookingConfirmation(current, 'PAYHERE');
            return;
          }
          markBookingHoldExpired(bookingHoldId);
          setHoldState('payment_pending');
          setPaymentMessage('PayHere is still verifying this transaction. The five-minute reservation has expired and the booking will not be confirmed unless the backend verifies a successful payment.');
          return;
        }
      }
      const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingHoldId)}`);
      const current = response.data?.data;
      if (current?.payment_status === 'COMPLETED') {
        goToBookingConfirmation(current, current.payment_method || paymentMethod);
        return;
      }
      if (current?.status === 'PENDING' && new Date(current.hold_expires_at).getTime() > Date.now() + serverClockOffsetMs) {
        refreshHoldCountdown();
        return;
      }
      setHoldState('expired');
      markBookingHoldExpired(bookingHoldId);
      setPaymentMessage('This booking hold has expired. Return to booking and select an available time to continue.');
    } catch (error) {
      setPaymentMessage('We could not verify this booking hold. Please check your connection and try again before paying.');
    } finally {
      expiryCheckRef.current = false;
    }
  }, [bookingHoldId, holdState, remainingSeconds, payHereOrderId, paymentMethod, refreshHoldCountdown, serverClockOffsetMs]);

  useEffect(() => {
    if (remainingSeconds === 0) verifyExpiredHold();
  }, [remainingSeconds, verifyExpiredHold]);

  useEffect(() => {
    if (holdState !== 'payment_pending' || !payHereOrderId || !bookingHoldId) return undefined;
    let active = true;
    const checkPendingPayHere = async () => {
      try {
        const statusResponse = await apiClient.get(
          `/bookings/${encodeURIComponent(bookingHoldId)}/payhere-status`,
          { params: { orderId: payHereOrderId } }
        );
        const status = statusResponse.data?.data?.status;
        if (!active) return;
        if (status === 'SUCCESS') {
          const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingHoldId)}`);
          if (active && !goToBookingConfirmation(response.data?.data, 'PAYHERE')) {
            markBookingHoldExpired(bookingHoldId);
            setHoldState('expired');
            setPaymentMessage('PayHere reported a successful payment after this reservation expired. The booking is not confirmed; the payment has been recorded for review.');
          }
        } else if (status === 'FAILED') {
          if (remainingSecondsRef.current > 0) {
            setHoldState('active');
            setPaymentMessage('PayHere reported that payment failed. You can retry while the booking hold is valid.');
          } else {
            setHoldState('expired');
            setPaymentMessage('The payment failed and the booking hold has expired. Select another available time to continue.');
          }
        }
      } catch (error) {
        // Keep the pending state until the backend can confirm a terminal result.
      }
    };
    checkPendingPayHere();
    const timer = setInterval(checkPendingPayHere, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [holdState, payHereOrderId, bookingHoldId]);

  const podName =
    booking.selectedPod?.name || 'FitPod Private Fitness Pod';

  const bookingType = booking.bookingType || 'Individual';

  const selectedTime = booking.selectedTime || '--:--';

  const goToBookingConfirmation = (confirmedBooking, method) => {
    if (confirmedBooking?.payment_status !== 'COMPLETED') return false;
    clearActiveBookingHold(bookingHoldId);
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

  const returnToBooking = () => navigation.navigate('MainTabs', { screen: 'Bookings' });

  const cancelBooking = async () => {
    if (cancellingRef.current || !bookingHoldId) return;
    cancellingRef.current = true;
    setCancelling(true);
    try {
      await apiClient.post(`/bookings/${encodeURIComponent(bookingHoldId)}/cancel`);
      clearActiveBookingHold(bookingHoldId);
      setHoldState('cancelled');
      navigation.goBack();
    } catch (error) {
      const expired = error.response?.status === 410;
      if (expired) {
        markBookingHoldExpired(bookingHoldId);
        setHoldState('expired');
      }
      setPaymentMessage(error.response?.data?.message || error.message || 'This booking could not be cancelled.');
    } finally {
      cancellingRef.current = false;
      setCancelling(false);
    }
  };

  const confirmCancelBooking = () => {
    if (cancellingRef.current) return;
    Alert.alert(
      'Cancel booking',
      'Are you sure you want to cancel this booking?',
      [
        { text: 'Keep Booking', style: 'cancel' },
        { text: 'Yes, Cancel', style: 'destructive', onPress: cancelBooking },
      ]
    );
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
      status: 'CONFIRMED',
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
    if (holdState !== 'active' || remainingSeconds <= 0) {
      await verifyExpiredHold();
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
      const bookingId = bookingHoldId;
      activeBooking = bookingHold;

      if (paymentMethod === 'WALLET') {
        if (payHereOrderId) {
          const statusResponse = await apiClient.get(
            `/bookings/${encodeURIComponent(bookingId)}/payhere-status`,
            { params: { orderId: payHereOrderId } }
          );
          const status = statusResponse.data?.data?.status;
          if (status === 'PENDING') {
            setPaymentMessage('PayHere is still verifying a previous attempt. Wait for its result before choosing wallet payment.');
            return;
          }
          if (status === 'SUCCESS') {
            const response = await apiClient.get(`/bookings/${encodeURIComponent(bookingId)}`);
            goToBookingConfirmation(response.data?.data, 'PAYHERE');
            return;
          }
        }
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

      const result = await startBookingPayHerePayment(bookingId, (order) => {
        setPayHereOrderId(order.orderId);
        setActiveBookingHold({ ...bookingHold, payHereOrderId: order.orderId });
      });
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
        if (result.status === 'success') {
          markBookingHoldExpired(bookingId);
          setHoldState('expired');
          setPaymentMessage('PayHere reported a successful payment after this reservation expired. The booking is not confirmed; the payment has been recorded for review.');
          return;
        }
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

          {/* Countdown follows the backend hold expiry and stays with this booking. */}
          <View className="bg-[#171717] border border-[#303030] rounded-2xl px-4 py-3 mb-5">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center">
                <Clock size={17} color={remainingSeconds < 60 ? '#FFB020' : GREEN} />
                <Text className="text-white text-xs font-semibold ml-2">
                  {holdState === 'expired' ? 'Reservation expired' : holdState === 'payment_pending' ? 'Payment verification' : 'Reservation held'}
                </Text>
              </View>
              {holdState === 'active' && (
                <Text className={`text-lg font-extrabold ${remainingSeconds < 60 ? 'text-[#FFB020]' : 'text-[#B6FF00]'}`}>
                  {`${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`}
                </Text>
              )}
            </View>
            {holdState === 'active' ? (
              <View className="h-1 rounded-full bg-[#303030] mt-2 overflow-hidden">
                <View style={{ height: '100%', width: `${Math.min(100, Math.max(0, (remainingSeconds / holdDurationSeconds) * 100))}%`, backgroundColor: remainingSeconds < 60 ? '#FFB020' : GREEN }} />
              </View>
            ) : (
              <Text className="text-[#A0A0A0] text-xs leading-5 mt-1">
                {holdState === 'payment_pending'
                  ? 'PayHere is still verifying this transaction. The booking is not confirmed until the server verifies payment.'
                  : 'Select another available time to continue.'}
              </Text>
            )}
          </View>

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
                  {booking.hourlyRateKnown === false
                    ? 'Rental amount'
                    : `${duration} ${duration === 1 ? 'hour' : 'hours'} × Rs. ${hourlyRate.toLocaleString('en-LK')}`}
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

        </ScrollView>

        {holdState === 'expired' && (
          <TouchableOpacity onPress={returnToBooking} className="mx-5 mb-2 rounded-xl border border-[#B6FF00] py-3 items-center">
            <Text className="text-[#B6FF00] font-bold">Select another time</Text>
          </TouchableOpacity>
        )}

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
            disabled={!canConfirmPayment || loading || holdState === 'payment_pending'}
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

          {bookingHoldId && holdState !== 'cancelled' && (
            <TouchableOpacity
              className="h-11 rounded-xl flex-row items-center justify-center border border-[#8F3A3A] mt-3"
              onPress={confirmCancelBooking}
              disabled={cancelling}
              activeOpacity={0.8}
            >
              {cancelling ? (
                <ActivityIndicator color="#F87171" />
              ) : (
                <>
                  <XCircle size={17} color="#F87171" />
                  <Text className="text-red-300 text-xs font-semibold ml-2">Cancel Booking</Text>
                </>
              )}
            </TouchableOpacity>
          )}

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
