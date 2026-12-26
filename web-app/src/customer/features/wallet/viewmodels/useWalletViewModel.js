import { useCallback, useEffect, useRef, useState } from 'react';
import { activity, money, walletBalance } from '../models/activity';
import { getWallet, listWalletTransactions } from '../services/walletService';

import useTopup from './useTopup';

const getData = response => response.data?.data;

const useWalletViewModel = () => {
  const [balance, setBalance] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [financialUnavailable, setFinancialUnavailable] = useState(false);
  const revision = useRef(0);

  const loadWallet = useCallback(async () => {
    const request = ++revision.current;
    setIsLoading(true);
    const [funds, ledger] = await Promise.allSettled([getWallet(), listWalletTransactions()]);
    if (revision.current !== request) return;
    const unavailable = [funds, ledger].some(result => result.status === 'rejected'
      && result.reason?.response?.status === 503
      && result.reason.response.data?.code === 'FINANCIAL_MAINTENANCE');
    setFinancialUnavailable(unavailable);
    const read = result => !unavailable && result.status === 'fulfilled' && result.value.data?.success !== false
      ? getData(result.value) : null;
    const rows = activity(read(ledger)?.transactions);
    setBalance(walletBalance(read(funds)));
    setTransactions(rows ?? []);
    setHistoryFailed(rows === null);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    const invalidate = () => { revision.current++; };
    const initial = window.setTimeout(loadWallet, 0);
    const resume = () => { if (!document.hidden) loadWallet(); };
    const restore = event => { if (event.persisted) resume(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', restore);
    return () => {
      invalidate();
      window.clearTimeout(initial);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', restore);
    };
  }, [loadWallet]);

  const formatPrice = useCallback(
    (amount) => money(amount) === null ? 'Unavailable' :
      `Rs. ${money(amount).toLocaleString('en-LK', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
    []
  );

  const topup = useTopup(loadWallet);
  return { balance, transactions, historyFailed, isLoading, formatPrice, loadWallet, ...topup, financialUnavailable };
};

export default useWalletViewModel;
