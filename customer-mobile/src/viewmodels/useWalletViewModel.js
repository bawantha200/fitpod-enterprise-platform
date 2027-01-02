import { walletAttempt } from '../features/payments/walletAttempt';
import { useState, useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { USER_KEY } from '../config/api';
import apiClient from '../services/api/apiClient';

const PRESET_AMOUNTS = [500, 1000, 2000, 5000, 10000];
const DEFAULT_AMOUNT = 2000;



const useWalletViewModel = (navigation, returnToCafe = false, returnToBooking = false) => {
  const [attemptOrder,setAttemptOrder] = useState(null);
  const [attemptStatus,setAttemptStatus] = useState(null);
  const [details,setDetails] = useState(null);
  const [userName, setUserName] = useState('');
  const [balance, setBalance] = useState(null);
  const [updatedAt, setUpdatedAt] = useState('');
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    AsyncStorage.getItem(USER_KEY)
      .then((rawUser) => {
        if (rawUser) setUserName(JSON.parse(rawUser).name || '');
      })
      .catch(() => console.warn('Could not load logged-in user.'));
  }, []);

  const loadWallet = useCallback(async () => {
    setLoadError('');
    setIsLoading(true);
    try {
      if (!returnToBooking && !returnToCafe) {
        const last = await walletAttempt().catch(() => ({ status:'pending' }));
        setAttemptStatus(last?.status);
        setAttemptOrder(last?.orderId);
      }
      const [walletResult, transactionResult] = await Promise.allSettled([
        apiClient.get('/wallet'),
        apiClient.get('/wallet/transactions?limit=20&page=1'),
      ]);
      if (walletResult.status === 'rejected') throw walletResult.reason;
      const value = walletResult.value.data?.data?.balance;
      if (walletResult.value.data?.success === false || (walletResult.value.data?.data?.currency && walletResult.value.data.data.currency !== 'LKR') ||
          typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error('Could not verify the wallet balance.');
      const { walletId, status, updatedAt: stamp } = walletResult.value.data.data;
      setDetails({ walletId, status, stamp });
      setBalance(value);
      setUpdatedAt(new Date().toLocaleString('en-LK', {
        dateStyle: 'medium',
        timeStyle: 'short', timeZone: 'Asia/Colombo',
      }));
      const rows = transactionResult.status === 'fulfilled' ? transactionResult.value.data?.data?.transactions : null;
      if (!Array.isArray(rows)) setLoadError('Could not load wallet transactions. Try again.');
      setTransactions((Array.isArray(rows) ? rows : []).map((item) => ({
        id: item.id, referenceId: item.referenceId,
        type: item.type,
        title: item.title,
        bookingId: item.bookingId || null,
        date: new Date(item.createdAt).toLocaleString('en-LK', {
          dateStyle: 'medium',
          timeStyle: 'short', timeZone: 'Asia/Colombo',
        }),
        amount: item.amount,
        status: item.status,
        balanceAfter: item.balanceAfter,
      })));
    } catch (error) {
      setDetails(null);
      setBalance(null);
      setUpdatedAt('');
      setTransactions([]);
      setLoadError(error.response?.data?.message || 'Could not load wallet. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, [returnToBooking,returnToCafe]);

  useFocusEffect(
    useCallback(() => {
      loadWallet();
    }, [loadWallet])
  );

  // Add Money sheet state
  const [isAddMoneyVisible, setIsAddMoneyVisible] = useState(false);
  const [amountText, setAmountText] = useState(String(DEFAULT_AMOUNT));
  const [isCustom, setIsCustom] = useState(false);

  const amount = Number(amountText) || 0;
  const inactive = details?.status === 'INACTIVE';
  const canContinue = !inactive && amount > 0 && amount <= 1000000 && Number(amount.toFixed(2)) === amount;

  const formatPrice = useCallback(
    (value) => !Number.isFinite(value) ? 'Unavailable' :
      `Rs. ${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    []
  );

  const openAddMoney = useCallback(() => {
    setAmountText(String(DEFAULT_AMOUNT));
    setIsCustom(false);
    setIsAddMoneyVisible(true);
  }, []);

  const closeAddMoney = useCallback(() => {
    setIsAddMoneyVisible(false);
  }, []);

  const handleSelectPreset = useCallback((value) => {
    setAmountText(String(value));
    setIsCustom(false);
  }, []);

  const handleSelectCustom = useCallback(() => {
    setAmountText('');
    setIsCustom(true);
  }, []);

  const handleChangeAmount = useCallback((text) => {
    if (!/^\d{0,7}$/.test(text)) return;
    const digits = text.replace(/^0+/, '');
    setAmountText(digits);
    setIsCustom(!PRESET_AMOUNTS.includes(Number(digits)));
  }, []);

  const handleContinueToPayment = useCallback(() => {
    if (inactive || !Number.isInteger(amount) || amount < 1 || amount > 1000000) return;

    setIsAddMoneyVisible(false);
    navigation.navigate('ReviewPayment', { amount, balance, returnToBooking, ...(returnToCafe ? { returnToCafe: true } : {}) });
  }, [inactive, amount, balance, navigation, returnToCafe, returnToBooking]);

  return {
    details, userName,
    balance,
    updatedAt,
    transactions,
    isLoading,
    loadError,
    loadWallet,
    formatPrice,
    attemptStatus, attemptOrder,
    // "Add Money" button on the wallet screen
    handleAddMoney: openAddMoney,
    // props for <AddMoneyModal />
    addMoney: {
      visible: !inactive && isAddMoneyVisible,
      onClose: closeAddMoney,
      presets: PRESET_AMOUNTS,
      amountText,
      amount,
      isCustom,
      canContinue,
      onSelectPreset: handleSelectPreset,
      onSelectCustom: handleSelectCustom,
      onChangeAmount: handleChangeAmount,
      onContinue: handleContinueToPayment,
    },
  };
};

export default useWalletViewModel;
