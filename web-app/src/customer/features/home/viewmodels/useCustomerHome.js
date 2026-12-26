import { useBookingResume, useQuery } from '../../bookings/viewmodels/useBookings';
import { useCallback, useEffect, useState } from 'react';
import { loadBanner, loadPods, loadBalance, loadBookings, loadDurations, loadInvitations, loadPass } from '../services/homeService';

function useResource(load, list = true) {
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt(n => n + 1), []);
  useBookingResume(refresh, load === loadBookings || load === loadBalance);
  const [result, setResult] = useState({});
  useEffect(() => {
    let active = true;
    // Skip effects discarded by StrictMode before issuing any requests.
    Promise.resolve().then(() => active && load()).then(data => {
      if (!active) return;
      const invalid = list ? !Array.isArray(data) || data.some(row => !row) : data == null;
      setResult(invalid ? { message: 'Unavailable' } : { data, received: performance.now() });
    }).catch(() => {
      if (active) setResult({ message: load === loadBalance ? 'Wallet balance unavailable.' : 'Could not load data.' });
    });
    return () => { active = false; };
  }, [attempt, list, load]);
  return { ...result, retry() { setResult({}); setAttempt(n => n + 1); } };
}

export function useCustomerHome() {
  const banner = useResource(loadBanner, false);
  const pods = useResource(loadPods);
  const pod = pods.data?.find(item => item.status !== 'MAINTENANCE' && item.isAvailable !== false);
  const bookings = useResource(loadBookings);
  const wallet = useResource(loadBalance, false);
  const invites = useResource(loadInvitations);
  const [date, setDate] = useState();
  const load = useCallback(signal => loadDurations(date,signal),[date]);
  const choices = useQuery(load,date || 'today');
  useBookingResume(choices.refresh);
  const durations = { data:choices.data?.durations, message:choices.error && 'Options unavailable', retry:choices.refresh };
  const [{tick, wall}, setNow] = useState(() => ({tick:performance.now(), wall:Date.now()}));
  const now = choices.data ? Date.parse(choices.data.serverNow) + Math.max(0,tick - choices.started) : wall;
  useEffect(() => {
    const timer = setInterval(() => setNow({tick:performance.now(), wall:Date.now()}), 1000);
    return () => clearInterval(timer);
  }, []);
  const sessions = bookings.data?.filter(b => b.status === 'CONFIRMED' && b.payment_status === 'COMPLETED')
    .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time)) || [];
  const upcoming = sessions.filter(b => Date.parse(b.start_time) > now);
  const current = sessions.find(b => Date.parse(b.start_time) <= now && Date.parse(b.end_time) > now);
  const pending = invites.data?.filter(i => i.actionable && i.invitation_status === 'PENDING'
    && Date.parse(i.group_deadline || i.hold_expires_at) > (i.server_now ? Date.parse(i.server_now) + Math.max(0,tick - invites.received) : now));
  const minutes = durations.data?.map(d => Number(d.durationMinutes)).filter(m => Number.isInteger(m) && m > 0);
  return { choices: choices.data, date, setDate, banner: banner.data, bannerLoading: !banner.data && !banner.message, pod, pods, bookings, wallet, invites, durations, minutes, upcoming, current, pending, now };
}

export function usePass(id, now) {
  const [pass, setPass] = useState(null);
  async function check() {
    setPass({ message: 'Checking pass…' });
    try {
      const detail = await loadPass(id);
      if (detail?.status === 'CONFIRMED' && detail.payment_status === 'COMPLETED'
        && detail.access_passcode_status === 'ACTIVE' && detail.access_passcode) {
        setPass({ code: detail.access_passcode, expires: Date.parse(detail.passcode_valid_until) });
      } else setPass({ message: 'No active pass.' });
    } catch {
      setPass({ message: 'Could not verify access.' });
    }
  }
  return { check, hide: () => setPass(null), message: pass?.message,
    code: pass?.expires > now ? pass.code : null };
}
