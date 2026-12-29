import { useCallback, useEffect, useRef, useState } from 'react';
import { activity, money, walletBalance } from '../models/activity';
import { getWallet } from '../services/walletService';

import { walletPages } from '../services/pages';
import useTopup from './useTopup';

const getData = response => response.data?.data;

const useWalletViewModel = (all = false) => {
  const [details, setDetails] = useState(null);
  const [balance, setBalance] = useState(null);
  const [transactions, setTransactions] = useState([]);
  // Hide the previous list immediately while switching between recent and full history.
  const [loadedMode, setLoadedMode] = useState(null);
  const isLoading = loadedMode !== all;
  const [historyFailed, setHistoryFailed] = useState(false);
  const [financialUnavailable, setFinancialUnavailable] = useState(false);
  const revision = useRef(0);

  const loadWallet = useCallback(async () => {
    const request = ++revision.current;
    setLoadedMode(null);
    const [funds, ledger] = await Promise.allSettled([getWallet(), walletPages(activity, undefined, '', all)]);
    if (revision.current !== request) return;
    const unavailable = [funds, ledger].some(result => result.status === 'rejected'
      && result.reason?.response?.status === 503
      && result.reason.response.data?.code === 'FINANCIAL_MAINTENANCE');
    setFinancialUnavailable(unavailable);
    const read = result => !unavailable && result.status === 'fulfilled' && result.value.data?.success !== false
      ? getData(result.value) : null;
    const rows = ledger.status === 'fulfilled' ? ledger.value : null;
    const wallet = read(funds);
    setDetails(wallet ? { id: wallet.walletId, status:wallet.status, updatedAt:wallet.updatedAt } : null);
    setBalance(walletBalance(read(funds)));
    setTransactions(rows ?? []);
    setHistoryFailed(rows === null);
    setLoadedMode(all);
  }, [all]);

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
  return { balance, details, transactions, historyFailed, isLoading, formatPrice, loadWallet, ...topup, financialUnavailable };
};

export default useWalletViewModel;
