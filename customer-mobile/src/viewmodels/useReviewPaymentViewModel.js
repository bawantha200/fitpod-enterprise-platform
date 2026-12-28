import { useState, useCallback, useRef } from 'react';
import { Alert } from 'react-native';

import { startPayment, checkTopup, isDemoMode } from '../services/paymentService';


const formatNumber = (value) =>
  Number(value || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const useReviewPaymentViewModel = ({ navigation, route }) => {
  const amount = route?.params?.amount ?? 0;
  const processing = useRef(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMessage, setProcessingMessage] = useState('');
  const [pendingOrder, setPendingOrder] = useState(null);

  const handleBack = useCallback(() => {
    if (!isProcessing) navigation.goBack();
  }, [isProcessing, navigation]);

  const handleConfirm = useCallback(async () => {
    if (processing.current || amount <= 0) return;
    processing.current = true;
    setIsProcessing(true);
    setProcessingMessage(pendingOrder ? 'Checking payment status…' : 'Preparing payment…');

    try {
      const result = pendingOrder ? await checkTopup(pendingOrder) : await startPayment({ amount, onStage: setProcessingMessage });

      if (result.status === 'success') {
        // replace => user cannot go "back" into the payment screen
        navigation.replace('PaymentSuccess', {
          amount: result.amount ?? amount,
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
      Alert.alert(
        error?.status === 503 ? 'Payment temporarily unavailable' : 'Unable to start payment',
        error?.status === 400 || error?.status === 403 || error?.status === 503 || error?.message?.startsWith('PayHere is unavailable')
          ? error.message : 'Check your connection and wallet status before trying again.'
      );
    } finally {
      processing.current = false;
      setIsProcessing(false);
    }
  }, [amount, pendingOrder, navigation]);

  return {
    amount,
    amountText: formatNumber(amount),
    isProcessing,
    processingMessage,
    checkingStatus: Boolean(pendingOrder),
    isDemoMode,
    handleBack,
    handleConfirm,
  };
};

export default useReviewPaymentViewModel;
