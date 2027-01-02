import { useCallback, useEffect, useRef, useState } from 'react';
import { loadBookings, loadBooking, loadGroup, loadInvitations, cancelBooking } from '../services/bookingService';
import { cancellation, validId } from '../models/booking';
import { DEFAULT_HISTORY_FILTERS, filterHistory, historyCounts } from '../models/bookingHistory';

export function useQuery(load, key) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState({});
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function request() {
      const started = performance.now();
      try {
        const data = await load(signal);
        if (!signal.aborted) setResult({ key, revision, data, started });
      } catch (error) {
        if (!signal.aborted) setResult({ key, revision, error: true, status: error.response?.status });
      }
    }
    // Cancel the first StrictMode setup before its network request starts.
    const timer = setTimeout(request, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, key, revision]);
  const current = result.key === key && result.revision === revision;
  return { ...(current ? result : {}), loading: Boolean(key && !current), refresh };
}

export function useClock() {
  const [clock, setClock] = useState(() => ({ wall: Date.now(), tick: performance.now() }));
  useEffect(() => {
    const timer = setInterval(() => setClock({ wall: Date.now(), tick: performance.now() }), 1000);
    return () => clearInterval(timer);
  }, []);
  return clock;
}

// Other tabs and browser back/forward cache can outlive a payment.
export function useBookingResume(refresh, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    function resume(event) {
      if (!document.hidden && (event.type === 'visibilitychange' || event.persisted)) refresh();
    }
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, [enabled, refresh]);
}

export function useBookings() {
  const list = useQuery(loadBookings, 'list');
  useBookingResume(list.refresh);
  const invitations = useQuery(loadInvitations, 'invitations');
  const [filters, setFilters] = useState(DEFAULT_HISTORY_FILTERS);
  const clock = useClock();
  const rows = list.data || [];
  const now = Date.parse(rows[0]?.server_now) + Math.max(0, clock.tick - list.started) || clock.wall;
  const invites = Array.isArray(invitations.data) ? invitations.data : [];
  const inviteNow = Date.parse(invites[0]?.server_now) + Math.max(0, clock.tick - invitations.started) || clock.wall;
  const pending = invites.filter(i => i.actionable === true && i.invitation_status === 'PENDING'
    && Date.parse(i.group_deadline || i.hold_expires_at) > inviteNow).length;
  return { list, filters, setFilters, now, pending, rows,
    counts: list.data && historyCounts(rows, now), matches: filterHistory(rows, filters, now),
    refresh() { list.refresh(); invitations.refresh(); } };
}

export function useBookingDetails(id, row, refreshList) {
  const load = useCallback(signal => loadBooking(id, signal), [id]);
  const { data, started, loading, error, status, refresh } = useQuery(load, id);
  const [expanded, setExpanded] = useState(false);
  const readGroup = useCallback(signal => loadGroup(id, signal), [id]);
  const group = useQuery(readGroup, expanded && data?.booking_type === 'SHARED' ? id : null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const submitting = useRef(false);
  const clock = useClock();
  const elapsed = Math.max(0, clock.tick - started);
  const now = Date.parse(data?.server_now) + elapsed || clock.wall;
  const action = cancellation(data, row, elapsed);

  const resumeDetails = useCallback(() => {
    if (!submitting.current) {
      setConfirming(false);
      refresh();
    }
  }, [refresh]);
  useBookingResume(resumeDetails);

  async function confirm() {
    if (submitting.current || !confirming || document.hidden) return;
    const latest = cancellation(data, row, performance.now() - started);
    if (!latest) {
      setConfirming(false);
      setNotice('Cancellation is no longer available.');
      refresh();
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      await cancelBooking(id, latest);
      setNotice(latest.refund?.destination === 'ORIGINAL_PAYMENT_METHOD'
        ? 'Booking cancelled. Check your receipt for the refund status.'
        : latest.paid ? 'Booking cancelled. Your refund was credited to FitPod Wallet.' : 'Booking cancelled.');
    } catch (e) {
      setNotice(e.response?.data?.message || 'Cancellation could not be verified. Check the updated status before trying again.');
    } finally {
      setConfirming(false);
      setBusy(false);
      submitting.current = false;
      refreshList();
      refresh();
    }
  }

  return { group, expanded, setExpanded, booking: data, loading, error, refresh, now, action, busy, notice, confirming, setConfirming, confirm,
    denied: !validId(id) || [403, 404].includes(status) };
}
