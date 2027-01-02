import { useState, useCallback, useRef, useEffect } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import usePaymentViewModel from '../../viewmodels/usePaymentViewModel';
import { startBookingPayHerePayment } from '../../services/bookingPayhereService';
import { getWalletBalance } from '../../services/walletService';
import {
  cancelBookingHold, getBookingPaymentStatus, getPaymentBooking, payBookingFromWallet,
} from './bookingPaymentApi';
import {
  clearActiveBookingHold,
  markBookingHoldExpired,
  setActiveBookingHold,
} from '../../services/bookingHoldService';

export default function useBookingPayment({ navigation, route }) {
  const {
    booking,
    paymentMethod,
    totalPrice,
    duration,
    hourlyRate,
    endTime,
    formattedDate,
    selectPaymentMethod: setMethod,
  } = usePaymentViewModel(route?.params || {});

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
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
  const [holdState, setHoldState] = useState(bookingHold?.payHereOrderId ? 'payment_pending' : bookingHoldId ? 'active' : 'missing');
  const [payHereOrderId, setPayHereOrderId] = useState(bookingHold?.payHereOrderId || null);
  const expiryCheckRef = useRef(false);
  const processingRef = useRef(false);
  const checkPendingPayHereRef = useRef(null);
  const holdCreatedAtMs = new Date(bookingHold?.created_at).getTime();
  const holdDurationSeconds = Number.isFinite(holdCreatedAtMs) && Number.isFinite(holdExpiresAtMs)
    ? Math.max(1, (holdExpiresAtMs - holdCreatedAtMs) / 1000)
    : Math.max(1, remainingSeconds);

  useEffect(() => {
    if (bookingHold) setActiveBookingHold(bookingHold);
  }, [bookingHold]);

  // Wallet balance from backend
  const [walletBalance, setWalletBalance] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(true);

  const [walletInactive, setWalletInactive] = useState(false);
  const balanceRevision = useRef(0);
  const loadBalance = useCallback(async () => {
    const revision = ++balanceRevision.current;
    try {
      setBalanceLoading(true);
      let inactive = false;
      const balance = await getWalletBalance(value => { inactive = value; });
      if (revision !== balanceRevision.current) return;
      setWalletInactive(inactive);
      setWalletBalance(balance);
    } catch (error) {
      if (revision === balanceRevision.current) setWalletBalance(null);
    } finally {
      if (revision === balanceRevision.current) setBalanceLoading(false);
    }
  }, []);

  // Refresh the balance whenever the payment screen regains focus.
  useFocusEffect(
    useCallback(() => {
      loadBalance();
    }, [loadBalance])
  );

  const hasSufficientBalance = walletBalance != null && walletBalance >= totalPrice;
  const remainingBalance = walletBalance - totalPrice;

  const canConfirmPayment =
    Number.isFinite(totalPrice) && totalPrice > 0 && holdState === 'active' && remainingSeconds > 0 && (paymentMethod === 'WALLET'
      ? !walletInactive && hasSufficientBalance && !balanceLoading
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

  const goToBookingConfirmation = useCallback((confirmedBooking, method) => {
    if (!mounted.current || confirmedBooking?.id !== bookingHoldId || confirmedBooking?.status !== 'CONFIRMED' || confirmedBooking?.payment_status !== 'COMPLETED') return false;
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
  }, [bookingHoldId, booking.guestName, navigation]);

  const verifyExpiredHold = useCallback(async () => {
    if (expiryCheckRef.current || holdState !== 'active' || remainingSeconds > 0 || !bookingHoldId) return;
    expiryCheckRef.current = true;
    try {
      if (payHereOrderId) {
        const status = await getBookingPaymentStatus(bookingHoldId, payHereOrderId);
        if (status === 'SUCCESS') {
          const confirmed = await getPaymentBooking(bookingHoldId);
          if (goToBookingConfirmation(confirmed, 'PAYHERE')) return;
          markBookingHoldExpired(bookingHoldId);
          setHoldState('expired');
          setPaymentMessage('PayHere reported a successful payment after this reservation expired. The booking is not confirmed; the payment has been recorded for review.');
          return;
        }
        if (status === 'PENDING') {
          const current = await getPaymentBooking(bookingHoldId);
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
      const current = await getPaymentBooking(bookingHoldId);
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
  }, [bookingHoldId, holdState, remainingSeconds, payHereOrderId, paymentMethod, refreshHoldCountdown, serverClockOffsetMs, goToBookingConfirmation]);

  useEffect(() => {
    if (remainingSeconds === 0) verifyExpiredHold();
  }, [remainingSeconds, verifyExpiredHold]);

  useEffect(() => {
    if (loading || holdState !== 'payment_pending' || !payHereOrderId || !bookingHoldId) return undefined;
    let active = true;
    let checking = false;
    const checkPendingPayHere = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        const status = await getBookingPaymentStatus(bookingHoldId, payHereOrderId);
        if (!active) return;
        if (status === 'SUCCESS') {
          const confirmed = await getPaymentBooking(bookingHoldId);
          if (active && !goToBookingConfirmation(confirmed, 'PAYHERE')) {
            markBookingHoldExpired(bookingHoldId);
            setHoldState('expired');
            setPaymentMessage('PayHere reported a successful payment after this reservation expired. The booking is not confirmed; the payment has been recorded for review.');
          }
        } else if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(status)) {
          setPayHereOrderId(null);
          const outcome = status.toLowerCase();
          if (remainingSecondsRef.current > 0) {
            setActiveBookingHold({ ...bookingHold, payHereOrderId: null });
            setHoldState('active');
            setPaymentMessage(`Payment ${outcome}. You can retry while the booking hold is valid.`);
          } else {
            setHoldState('expired');
            setPaymentMessage(`Payment ${outcome}. The booking hold has expired. Select another available time to continue.`);
          }
        }
      } catch (error) {
        // Keep the pending state until the backend can confirm a terminal result.
      } finally {
        checking = false;
      }
    };
    checkPendingPayHereRef.current = checkPendingPayHere;
    checkPendingPayHere();
    const timer = setInterval(checkPendingPayHere, 3000);
    return () => {
      active = false;
      checkPendingPayHereRef.current = null;
      clearInterval(timer);
    };
  }, [loading, holdState, payHereOrderId, bookingHoldId, bookingHold, goToBookingConfirmation]);

  const returnToBooking = () => navigation.navigate('MainTabs', { screen: 'Bookings' });

  const cancelBooking = async () => {
    if (cancellingRef.current || processingRef.current || holdState === 'payment_pending' || !bookingHoldId) return;
    cancellingRef.current = true;
    setCancelling(true);
    try {
      await cancelBookingHold(bookingHoldId);
      if (!mounted.current) return;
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

  const handleConfirmPayment = async () => {
    if (processingRef.current || cancellingRef.current) return;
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
    setLoadingMessage(paymentMethod === 'WALLET' ? 'Processing payment…' : 'Preparing payment…');
    setPaymentMessage(null);
    let activeBooking = null;
    let startedOrder = false;
    try {
      const bookingId = bookingHoldId;
      activeBooking = await getPaymentBooking(bookingId);
      if (!mounted.current) return;
      if (activeBooking.payment_status === 'COMPLETED') {
        goToBookingConfirmation(activeBooking, activeBooking.payment_method);
        return;
      }
      if (!activeBooking.is_organizer || activeBooking.booking_type !== 'SOLO' ||
          activeBooking.status !== 'PENDING' || activeBooking.payment_status !== 'PENDING' ||
          !(Date.parse(activeBooking.hold_expires_at) > Date.parse(activeBooking.server_now)) ||
          !(totalPrice > 0) || Number(activeBooking.total_amount) !== totalPrice) {
        setPaymentMessage('Reservation changed. Review your booking before paying.');
        return;
      }

      if (paymentMethod === 'WALLET') {
        if (payHereOrderId) {
          const status = await getBookingPaymentStatus(bookingId, payHereOrderId);
          if (status === 'PENDING') {
            setPaymentMessage('PayHere is still verifying a previous attempt. Wait for its result before choosing wallet payment.');
            return;
          }
          if (status === 'SUCCESS') {
            const confirmed = await getPaymentBooking(bookingId);
            goToBookingConfirmation(confirmed, 'PAYHERE');
            return;
          }
        }
        let inactive = false;
        const freshBalance = await getWalletBalance(value => { inactive = value; });
        if (!mounted.current) return;
        balanceRevision.current++;
        setBalanceLoading(false);
        setWalletBalance(freshBalance);
        setWalletInactive(inactive);
        if (inactive) {
          setPaymentMessage('Wallet inactive. Choose card payment.');
          return;
        }
        if (!Number.isFinite(freshBalance)) {
          setPaymentMessage('Wallet balance is unavailable. Please try again.');
          return;
        }
        if (freshBalance < totalPrice) {
          setPaymentMessage('Insufficient Wallet balance.');
          return;
        }
        const payment = await payBookingFromWallet(bookingId);
        if (payment?.status !== 'COMPLETED') {
          setPaymentMessage('Wallet payment is unverified. Check My Bookings before retrying.');
          return;
        }
        const confirmedBooking = await getPaymentBooking(bookingId);
        if (!goToBookingConfirmation(confirmedBooking, 'WALLET')) {
          setPaymentMessage('Payment could not be verified. Your booking is not confirmed yet. Please retry or check your booking history.');
          return;
        }
        await loadBalance();
        return;
      }

      const result = await startBookingPayHerePayment(bookingId, (order) => {
        if (!mounted.current) return;
        startedOrder = true;
        setPayHereOrderId(order.orderId);
        setActiveBookingHold({ ...bookingHold, payHereOrderId: order.orderId });
        if (order.status !== 'pending') setLoadingMessage('Opening PayHere…');
      }, () => {
        if (mounted.current) setLoadingMessage('Awaiting payment confirmation…');
      });
      if (['failed', 'cancelled', 'expired'].includes(result.status)) {
        setPayHereOrderId(null);
        setActiveBookingHold({ ...bookingHold, payHereOrderId: null });
        setPaymentMessage(`Payment ${result.status}. You can retry while the hold is valid.`);
        return;
      }
      if (result.status === 'pending') {
        setHoldState('payment_pending');
        const message = result.checkout === 'error' ? 'PayHere could not complete checkout. Checking the payment status.'
          : result.checkout === 'dismissed' ? 'PayHere checkout closed. Checking the payment status.'
          : 'Waiting for PayHere confirmation. Check your booking status before retrying.';
        setPaymentMessage(result.diagnostic ? `${message}\nPayHere diagnostic ${result.diagnostic}` : message);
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
      if (error.code === 'SDK_UNAVAILABLE') {
        setPaymentMessage('Use a PayHere-enabled development build for card payment, or select Wallet.');
        return;
      }
      if (activeBooking?.id) {
        try {
          const confirmedBooking = await getPaymentBooking(activeBooking.id);
          if (confirmedBooking?.payment_status === 'COMPLETED') {
            goToBookingConfirmation(confirmedBooking, paymentMethod);
            return;
          }
        } catch (verificationError) {
          // Keep the customer on Payment when the server cannot verify completion.
        }
      }
      if (paymentMethod === 'WALLET') await loadBalance();
      if (paymentMethod === 'PAYHERE' && startedOrder) setHoldState('payment_pending');
      setPaymentMessage('Payment could not be verified. Check My Bookings before retrying.');
    } finally {
      processingRef.current = false;
      setLoading(false);
    }
  };

  return {
    booking, paymentMethod, totalPrice, duration, hourlyRate, endTime, formattedDate,
    loading, loadingMessage, paymentMessage, cancelling, bookingHoldId, remainingSeconds, holdState,
    holdDurationSeconds, walletInactive, walletBalance, balanceLoading, hasSufficientBalance,
    remainingBalance, canConfirmPayment, returnToBooking, cancelBooking, handleConfirmPayment,
    checkPaymentStatus() { void checkPendingPayHereRef.current?.(); },
    selectPaymentMethod(method) {
      setPaymentMessage(null);
      setMethod(method);
    },
  };
}
