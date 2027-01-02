import { useState, useCallback, useRef } from 'react';
import { Alert } from 'react-native';

import { startPayment, checkTopup, isDemoMode } from '../services/paymentService';


const formatNumber = (value) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const useReviewPaymentViewModel = ({ navigation, route }) => {
  const returnToBooking = route?.params?.returnToBooking === true;
  const returnToCafe = route?.params?.returnToCafe === true;
  const amount = route?.params?.amount ?? 0;
  const submitting = useRef(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMessage, setProcessingMessage] = useState('');
  const [detailOrder, setDetailOrder] = useState(null);
  const [pendingOrder, setPendingOrder] = useState(null);

  const handleBack = useCallback(() => {
    if (!isProcessing) navigation.goBack();
  }, [isProcessing, navigation]);

  const handleConfirm = useCallback(async () => {
    if (submitting.current || isProcessing || !Number.isInteger(amount) || amount < 1 || amount > 1000000) return;
    submitting.current = true;

    setIsProcessing(true);
    setProcessingMessage(pendingOrder ? 'Checking payment status…' : 'Preparing payment…');

    try {
      const result = pendingOrder ? await checkTopup(pendingOrder) : await startPayment({ amount, onStage: setProcessingMessage });

      setDetailOrder(result.orderId || null);
      if (result.status === 'unsupported') {
        Alert.alert('PayHere unavailable', 'Use a PayHere-enabled development build.');
        return;
      }
      if (result.status === 'unavailable') {
        Alert.alert('Top-up unavailable', 'Check your account and try again.');
        return;
      }
      if (result.status === 'failed' || result.status === 'cancelled') {
        setPendingOrder(null);
        Alert.alert('Top-up ' + result.status, 'FitPod verified this payment status.');
        return;
      }
      if (returnToBooking && ['success', 'pending'].includes(result.status)) {
        navigation.goBack();
        Alert.alert('Check Wallet balance', 'Review your reservation before paying. No booking payment was submitted.');
        return;
      }
      if (returnToCafe && (result.status === 'success' || result.status === 'pending')) {
        navigation.goBack();
        Alert.alert(result.status === 'success' ? 'Wallet topped up' : 'Top-up awaiting verification',
          'Check your Wallet balance before confirming your Café order. No order payment was submitted.');
        return;
      }
      if (result.status === 'success') {
        // replace => user cannot go "back" into the payment screen
        navigation.replace('PaymentSuccess', {
          amount: result.amount, paidAt: result.paidAt, paymentReference: result.paymentReference,
          orderId: result.orderId,
          newBalance: result.newBalance,
        });
        return;
      }

      if (result.status === 'pending') {
        setPendingOrder(result.orderId || null);
        const message = result.checkout === 'error'
          ? 'PayHere could not complete checkout. Check the payment status before trying again.'
          : result.checkout === 'dismissed'
            ? 'PayHere checkout closed. Check the payment status before trying again.'
            : 'Your wallet will update after the server confirms this payment. Check its status before trying again.';
        Alert.alert(
          'Payment awaiting confirmation',
          result.diagnostic ? `${message}\nPayHere diagnostic ${result.diagnostic}` : message
        );
        return;
      }

      setPendingOrder(null);
      Alert.alert('Payment unsuccessful', 'The server reported a failed or cancelled payment. You can try again.');
    } catch (error) {
      if (error.code === 'WALLET_INACTIVE') {
        Alert.alert('Wallet inactive', 'New top-ups are unavailable. Return to Wallet to check your status.');
        return;
      }
      Alert.alert(
        error?.status === 503 ? 'Payment temporarily unavailable' : 'Unable to start payment',
        error?.status === 400 || error?.status === 403 || error?.status === 503 || error?.message?.startsWith('PayHere is unavailable')
          ? error.message : 'Check your connection and wallet status before trying again.'
      );
    } finally {
      submitting.current = false;
      setIsProcessing(false);
    }
  }, [pendingOrder, amount, isProcessing, navigation, returnToCafe, returnToBooking]);

  return {
    amount,
    amountText: formatNumber(amount),
    isProcessing,
    processingMessage,
    checkingStatus: Boolean(pendingOrder), detailOrder,
    isDemoMode,
    handleBack,
    handleConfirm,
  };
};

export default useReviewPaymentViewModel;
