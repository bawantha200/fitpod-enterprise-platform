import { useCallback, useEffect, useState } from 'react';
import { useStaffSession } from '../../../auth/staffSessionContext';
import cafeStaffReportApi from '../services/cafeStaffReportApi.js';
import { validateCafeReportDates } from '../models/cafeStaffReport.js';

function todayIn(timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function localTimeZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Colombo'; }
  catch { return 'Asia/Colombo'; }
}

export default function useStaffCafeReport() {
  const { session, restore } = useStaffSession();
  const available = Boolean(session?.permissions.includes('operations.cafe_reports.read'));
  const [timeZone] = useState(localTimeZone);
  const [initialDate] = useState(() => todayIn(timeZone));
  const [from, setFrom] = useState(initialDate);
  const [to, setTo] = useState(initialDate);
  const [orderType, setOrderType] = useState('all');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const key = `${from}:${to}:${timeZone}:${orderType}:${revision}`;
  const current = result?.key === key ? result : null;
  const dateError = validateCafeReportDates(from, to);

  useEffect(() => {
    if (!available) return undefined;
    if (dateError) return undefined;
    const controller = new AbortController();
    cafeStaffReportApi.getReport({ from, to, timeZone, orderType }, controller.signal)
      .then((report) => {
        if (!controller.signal.aborted) setResult({ key, report, error: '' });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult({ key, report: null, error: error.message || 'Café report could not be loaded.' });
        if (error.status === 401 || error.status === 403) void restore();
      });
    return () => controller.abort();
  }, [available, dateError, from, key, orderType, restore, timeZone, to]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return {
    available,
    from,
    setFrom,
    to,
    setTo,
    timeZone,
    orderType,
    setOrderType,
    loading: available && !dateError && !current,
    error: dateError || current?.error || '',
    validationError: dateError,
    report: current?.report || null,
    reload,
  };
}
