import { useCallback, useEffect, useRef, useState } from 'react';
import { getWallet, walletBalance, listWalletTransactions } from '../../wallet/services/walletService';

export default function useCafeFunds() {
  const [funds, setFunds] = useState({ balance: null, isLoading: true });
  const revision = useRef(0);
  const loadWallet = useCallback(async () => {
    const request = ++revision.current;
    setFunds({ balance: null, isLoading: true });
    let balance = null, details = null;
    try {
      const { data } = await getWallet();
      if (data?.success === true) {
        balance = walletBalance(data.data);
        details = { status: data.data?.status };
      }
    } catch { /* Leave balance unavailable. Card checkout remains available. */ }
    if (revision.current === request) setFunds({ balance, details, isLoading: false });
  }, []);
  useEffect(() => {
    const pending = revision;
    const resume = () => { if (!document.hidden) void loadWallet(); };
    const initial = setTimeout(resume, 0);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      pending.current++;
      clearTimeout(initial);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [loadWallet]);
  const refreshActivity = () => Promise.allSettled([loadWallet(), listWalletTransactions()]);
  return { ...funds, loadWallet, refreshActivity };
}
