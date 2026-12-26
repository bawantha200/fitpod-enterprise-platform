import { useEffect, useState } from 'react';
import { loadPaymentHistory } from '../services/history';

export default function usePaymentHistory() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ phase: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadPaymentHistory(signal).then(items => {
      if (!signal.aborted) setState(items ? { phase: 'ready', items } : { phase: 'unavailable' });
    }).catch(error => {
      if (!signal.aborted) setState({ phase: ['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)
        ? 'timeout' : 'unavailable' });
    });
    return () => controller.abort();
  }, [attempt]);
  return { ...state, retry() {
    setState({ phase: 'loading' });
    setAttempt(value => value + 1);
  } };
}
