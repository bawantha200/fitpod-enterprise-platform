import { useState, useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { USER_KEY } from '../config/api';
import apiClient from '../services/api/apiClient';

const PRESET_AMOUNTS = [500, 1000, 2000, 5000, 10000];
const DEFAULT_AMOUNT = 2000;

/* Sample data from the original static mock; wallet data now comes from the API.
const INITIAL_TRANSACTIONS = [
  {
    id: 'FP-261030-014',
    type: 'debit',
    title: 'Pod booking · Individual',
    date: '27 Oct 2026 · 09:36 AM',
    amount: 4000,
    status: 'Successful',
    balanceAfter: 6500,
  },
  {
    id: 'WT-261027-006',
    type: 'credit',
    title: 'Wallet top-up',
    date: '27 Oct 2026 · 09:30 AM',
    amount: 10000,
    status: 'Successful',
    balanceAfter: 10500,
  },
  {
    id: 'FP-261024-009',
    type: 'debit',
    title: 'Pod booking · Completed',
    date: '24 Oct 2026 · 10:00 AM',
    amount: 2000,
    status: 'Successful',
    balanceAfter: 500,
  },
  {
    id: 'WT-261023-004',
    type: 'credit',
    title: 'Wallet top-up',
    date: '23 Oct 2026 · 06:20 PM',
    amount: 2500,
    status: 'Successful',
    balanceAfter: 2500,
  },
];
*/

const useWalletViewModel = (navigation) => {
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
      const [walletResult, transactionResult] = await Promise.allSettled([
        apiClient.get('/wallet'),
        apiClient.get('/wallet/transactions?limit=20'),
      ]);
      if (walletResult.status === 'rejected') throw walletResult.reason;
      const value = walletResult.value.data?.data?.balance;
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Could not verify the wallet balance.');
      setBalance(value);
      setUpdatedAt(new Date().toLocaleString('en-LK', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }));
      const rows = transactionResult.status === 'fulfilled' ? transactionResult.value.data?.data?.transactions : null;
      if (!Array.isArray(rows)) setLoadError('Could not load wallet transactions. Try again.');
      setTransactions((Array.isArray(rows) ? rows : []).map((item) => ({
        id: item.referenceId || item.id,
        type: item.type,
        title: item.title,
        bookingId: item.bookingId || null,
        date: new Date(item.createdAt).toLocaleString('en-LK', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
        amount: Number(item.amount),
        status: item.status,
        balanceAfter: Number(item.balanceAfter || 0),
      })));
    } catch (error) {
      setBalance(null);
      setUpdatedAt('');
      setTransactions([]);
      setLoadError(error.response?.data?.message || 'Could not load wallet. Check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, []);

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
  const canContinue = amount > 0 && amount <= 1000000 && Number(amount.toFixed(2)) === amount;

  const formatPrice = useCallback(
    (value) =>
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
    const digits = text.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7);
    setAmountText(digits);
    setIsCustom(!PRESET_AMOUNTS.includes(Number(digits)));
  }, []);

  const handleContinueToPayment = useCallback(() => {
    if (amount <= 0) return;

    setIsAddMoneyVisible(false);
    navigation.navigate('ReviewPayment', { amount, balance });
  }, [amount, balance, navigation]);

  const handleViewHistory = useCallback(() => {
    // TODO: navigate to full transaction history screen
    console.log('All history coming soon');
  }, []);

  return {
    userName,
    balance,
    updatedAt,
    transactions,
    isLoading,
    loadError,
    loadWallet,
    formatPrice,
    handleViewHistory,
    // "Add Money" button on the wallet screen
    handleAddMoney: openAddMoney,
    // props for <AddMoneyModal />
    addMoney: {
      visible: isAddMoneyVisible,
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
