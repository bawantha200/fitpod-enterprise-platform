import { useCallback, useEffect, useRef, useState } from 'react';
import apiClient from '../../shared/services/api/apiClient';

const PRESET_AMOUNTS = [500, 1000, 2000, 5000, 10000];
const MIN_TOPUP = 1;
const MAX_TOPUP = 1000000;
const POLL_INTERVAL_MS = 1500;
const POLL_MAX_TRIES = 20;

const getData = (response) => response.data?.data;

const getErrorMessage = (error) => {
  if (error.response?.status === 401) return 'Your session has expired. Please sign in again.';
  if (!error.response && (error.code === 'ERR_NETWORK' || error.message === 'Network Error')) {
    return 'Cannot connect to FitPod right now. Check your connection and try again.';
  }
  if (error.response?.status === 400) return error.response.data?.message || 'Check the amount and try again.';
  if (error.response?.status >= 500) return 'FitPod could not complete this request. Please try again shortly.';
  return error.response?.data?.message || 'Something went wrong. Please try again.';
};

const clearPaymentQuery = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('payment');
  url.searchParams.delete('order_id');
  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
};

const useWalletViewModel = () => {
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [amountText, setAmountText] = useState('2000');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const handledPaymentRef = useRef(false);

  const loadWallet = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const [walletResponse, transactionsResponse] = await Promise.all([
        apiClient.get('/wallet'),
        apiClient.get('/wallet/transactions?limit=100'),
      ]);

      const wallet = getData(walletResponse);
      const transactionData = getData(transactionsResponse);
      setBalance(Number(wallet?.balance || 0));
      setTransactions(transactionData?.transactions || []);
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(loadWallet, 0);
    return () => window.clearTimeout(timer);
  }, [loadWallet]);

  useEffect(() => {
    if (handledPaymentRef.current) return undefined;

    const params = new URLSearchParams(window.location.search);
    const paymentResult = params.get('payment');
    const orderId = params.get('order_id');
    if (!paymentResult) return undefined;

    handledPaymentRef.current = true;

    if (paymentResult === 'cancel') {
      clearPaymentQuery();
      window.setTimeout(() => {
        setNotice({
          type: 'info',
          text: 'Checkout was cancelled. Your wallet has not been charged.',
        });
        loadWallet();
      }, 0);
      return undefined;
    }

    if (paymentResult !== 'return' || !orderId) {
      clearPaymentQuery();
      return undefined;
    }

    let isCancelled = false;
    const confirmPayment = async () => {
      setNotice({ type: 'pending', text: 'Checking your PayHere payment…' });

      for (let attempt = 0; attempt < POLL_MAX_TRIES; attempt += 1) {
        if (isCancelled) return;

        try {
          const response = await apiClient.get(
            `/wallet/topups/${encodeURIComponent(orderId)}`
          );
          const topup = getData(response);

          if (topup?.status === 'paid') {
            await loadWallet();
            setReceipt({ orderId: topup.orderId, amount: Number(topup.amount), newBalance: Number(topup.newBalance) });
            setNotice({
              type: 'success',
              text: `Rs. ${Number(topup.amount).toLocaleString('en-LK', {
                minimumFractionDigits: 2,
              })} was added to your wallet.`,
            });
            clearPaymentQuery();
            return;
          }

          if (topup?.status === 'failed' || topup?.status === 'cancelled') {
            setNotice({
              type: 'error',
              text: 'PayHere did not complete this payment. You have not been charged.',
            });
            await loadWallet();
            clearPaymentQuery();
            return;
          }
        } catch (pollError) {
          if (attempt === POLL_MAX_TRIES - 1 && !isCancelled) {
            setNotice({ type: 'error', text: getErrorMessage(pollError) });
            clearPaymentQuery();
            return;
          }
        }

        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      }

      if (!isCancelled) {
        setNotice({
          type: 'pending',
          text: 'Your payment is still being confirmed. Refresh the wallet in a moment.',
        });
        clearPaymentQuery();
      }
    };

    confirmPayment();
    return () => {
      isCancelled = true;
    };
  }, [loadWallet]);

  const selectPreset = useCallback((amount) => {
    setAmountText(String(amount));
  }, []);

  const handleAmountChange = useCallback((event) => {
    const digits = event.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7);
    setAmountText(digits);
  }, []);

  const startPayHereCheckout = useCallback(async () => {
    const amount = Number(amountText);
    if (!Number.isFinite(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      setError(`Enter an amount from Rs. ${MIN_TOPUP.toLocaleString('en-LK')} to Rs. ${MAX_TOPUP.toLocaleString('en-LK')}.`);
      return;
    }

    setError('');
    setNotice(null);
    setIsSubmitting(true);
    setIsReviewing(false);

    try {
      const response = await apiClient.post('/wallet/topups', {
        amount,
        platform: 'web',
      });
      const checkout = getData(response);

      if (!checkout?.hash || !checkout?.checkoutUrl) {
        throw new Error('The server did not return PayHere checkout details.');
      }

      const returnUrl = new URL('/wallet', window.location.origin);
      returnUrl.searchParams.set('payment', 'return');
      returnUrl.searchParams.set('order_id', checkout.orderId);

      const cancelUrl = new URL('/wallet', window.location.origin);
      cancelUrl.searchParams.set('payment', 'cancel');
      cancelUrl.searchParams.set('order_id', checkout.orderId);

      const fields = {
        merchant_id: checkout.merchantId,
        return_url: returnUrl.toString(),
        cancel_url: cancelUrl.toString(),
        notify_url: checkout.notifyUrl,
        order_id: checkout.orderId,
        items: checkout.items,
        currency: checkout.currency,
        amount: checkout.amount,
        first_name: checkout.firstName,
        last_name: checkout.lastName,
        email: checkout.email,
        phone: checkout.phone,
        address: checkout.address,
        city: checkout.city,
        country: checkout.country,
        hash: checkout.hash,
      };

      const form = document.createElement('form');
      form.method = 'post';
      form.action = checkout.checkoutUrl;
      form.style.display = 'none';

      Object.entries(fields).forEach(([name, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = String(value ?? '');
        form.appendChild(input);
      });

      document.body.appendChild(form);
      form.submit();
    } catch (checkoutError) {
      setError(getErrorMessage(checkoutError));
      setIsSubmitting(false);
      setIsReviewing(false);
    }
  }, [amountText]);

  const openPaymentReview = useCallback(() => {
    const amount = Number(amountText);
    if (!Number.isFinite(amount) || amount < MIN_TOPUP || amount > MAX_TOPUP) {
      setError(`Enter an amount from Rs. ${MIN_TOPUP.toLocaleString('en-LK')} to Rs. ${MAX_TOPUP.toLocaleString('en-LK')}.`);
      return;
    }
    setError('');
    setReceipt(null);
    setIsReviewing(true);
  }, [amountText]);

  const formatPrice = useCallback(
    (amount) =>
      `Rs. ${Number(amount || 0).toLocaleString('en-LK', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    []
  );

  return {
    balance,
    transactions,
    amountText,
    presetAmounts: PRESET_AMOUNTS,
    isLoading,
    isSubmitting,
    error,
    notice,
    receipt,
    isReviewing,
    setIsReviewing,
    formatPrice,
    loadWallet,
    selectPreset,
    handleAmountChange,
    startPayHereCheckout,
    openPaymentReview,
  };
};

export default useWalletViewModel;
