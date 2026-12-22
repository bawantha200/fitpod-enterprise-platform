import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useClock, useQuery } from '../../bookings/viewmodels/useBookings';
import { dayKey, validDay, remaining } from '../models/availability';
import { loadOptions, availability, recoverHold, reserve } from '../services/reservationService';

export default function useNewBooking() {
  const [params, setParams] = useSearchParams();
  const clock = useClock();
  const options = useQuery(loadOptions, 'options');
  const [created, setCreated] = useState(null);
  const recover = useCallback(async signal => {
    const current = await recoverHold(signal);
    if (!signal.aborted) setCreated(null);
    return current;
  }, []);
  const recovery = useQuery(recover, 'holds');
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  const hold = created?.booking || recovery.data;
  const seconds = remaining(hold, Math.max(0,clock.tick - (created?.started ?? recovery.started)));
  const today = dayKey(clock.wall);
  const requested = params.get('date');
  const date = validDay(requested,today) ? requested : today;
  const { pods = [], durations } = options.data || {};
  const pod = pods.find(p => p.id === params.get('pod')) || pods[0];
  const podId = pod?.id;
  const load = useCallback(signal => availability(date,podId,durations,signal), [date,podId,durations]);
  const schedule = useQuery(load, podId && durations?.length && date + podId);
  const times = (schedule.data?.times || []).map(([minute,slots]) => [minute,slots.filter(s => s.start > clock.wall)]);
  const available = times.filter(([,slots]) => slots.length);
  const preferred = params.has('start') ? Number(params.get('start')) : -1;
  const length = Number(params.get('length'));
  const chosen = available.find(([minute]) => minute === preferred)
    || available.find(([,slots]) => slots.some(s => s.length === (length || 60))) || available[0];
  const ends = chosen?.[1] || [];
  const slot = ends.find(s => s.length === length) || ends[0];
  const ready = !busy && !recovery.loading && !recovery.error && !hold && !!slot;

  function select(changes) {
    if (busy || hold) return;
    setReview(null);
    setNotice('');
    const next = new URLSearchParams(params);
    for (const [key,value] of Object.entries(changes)) next.set(key,value);
    setParams(next, { replace: true, preventScrollReset: true });
  }

  const { refresh: reload } = recovery;
  const { refresh } = schedule;
  useEffect(() => {
    function resume(event) {
      if (document.hidden || lock.current || (event.type === 'pageshow' && !event.persisted)) return;
      setReview(null);
      reload();
      refresh();
    }
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pageshow',resume);
    return () => {
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('pageshow',resume);
    };
  }, [reload,refresh]);

  async function submit() {
    if (lock.current || !ready || !review || review !== slot || slot.start <= clock.wall) return;
    lock.current = true;
    setBusy(true);
    try {
      setCreated(await reserve(slot));
      setNotice('');
    } catch (error) {
      setNotice(error.response?.status === 409
        ? 'That time is no longer available. Review the updated times.'
        : 'Could not verify your reservation. Check My Bookings before trying again.');
      reload();
      refresh();
    } finally {
      lock.current = false;
      setReview(null);
      setBusy(false);
    }
  }

  function groupRejected(reason) {
    setReview(null);
    setNotice(reason);
    refresh();
  }

  function restart() {
    setCreated(null);
    setNotice('The temporary reservation expired. Choose an available session.');
    reload();
    refresh();
  }
  const changed = (requested && requested !== date) || (preferred >= 0 && preferred !== slot?.minute)
    || (length && length !== slot?.length);
  return { groupRejected, group: params.get('type') === 'group', options, pods, pod, durations, today, date, select, schedule, times, ends, slot, recovery,
    starts: available.map(([minute]) => minute), ready, hold, seconds, busy, review, setReview, submit, restart,
    notice: notice || (slot && changed ? 'The requested selection is unavailable. Check the alternative below.' : '') };
}
