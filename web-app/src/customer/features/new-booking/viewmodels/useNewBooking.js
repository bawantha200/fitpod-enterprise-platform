import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useClock, useQuery } from '../../bookings/viewmodels/useBookings';
import { validDay, remaining } from '../models/availability';
import { loadOptions, availability, recoverHold, reserve } from '../services/reservationService';

export default function useNewBooking() {
  const [params, setParams] = useSearchParams();
  const clock = useClock();
  const requested = params.get('date');
  const requestedPod = params.get('pod');
  const selected = validDay(requested, '0100-01-01') ? requested : undefined;
  const fetchOptions = useCallback(signal => loadOptions(selected, signal, requestedPod), [selected, requestedPod]);
  const options = useQuery(fetchOptions, `${selected || 'options'}:${requestedPod || ''}`);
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
  const { today, lastDate, date, serverNow, selectionKey, pods = [], durations } = options.data || {};
  const now = Date.parse(serverNow) + Math.max(0, clock.tick - options.started);
  const pod = params.has('pod') ? pods.find(p => p.id === params.get('pod')) : pods[0];
  const podId = pod?.id;
  const load = useCallback(signal => availability(date,podId,durations,signal,selectionKey), [date,podId,durations,selectionKey]);
  const schedule = useQuery(load, podId && durations?.length && date + podId + selectionKey + options.started);
  const times = (schedule.data?.times || []).map(([minute,slots]) => [minute,slots.filter(s => s.start > now)]);
  const available = times.filter(([,slots]) => slots.length);
  const preferred = params.has('start') ? Number(params.get('start')) : -1;
  const length = Number(params.get('length'));
  const chosen = available.find(([minute]) => minute === preferred);
  const ends = chosen?.[1] || [];
  const slot = ends.find(s => s.length === length && (!params.has('duration') || params.get('duration') === s.durationId));
  const invalid = Boolean(options.data && (!options.data.allowed || (requested && requested !== date) ||
    (schedule.data && ((preferred >= 0 && !chosen) || (length && !slot)))));
  useEffect(() => {
    if (!invalid || hold || busy || !params.has('start')) return;
    const next = new URLSearchParams(params);
    for (const key of ['start','duration','length']) next.delete(key);
    next.set('unavailable','1');
    setParams(next,{replace:true,preventScrollReset:true});
  }, [invalid,hold,busy,params,setParams]);
  const ready = !busy && !recovery.loading && !recovery.error && !hold && !!slot;

  function select(changes) {
    if (busy || hold) return;
    setReview(null);
    setNotice('');
    const next = new URLSearchParams(params);
    next.delete('unavailable');
    if (date) next.set('date',date);
    if ('date' in changes || 'pod' in changes) next.delete('start');
    if ('start' in changes || 'date' in changes || 'pod' in changes) {
      next.delete('length');
      next.delete('duration');
    }
    if (changes.length) next.set('duration',ends.find(s => s.length === changes.length)?.durationId);
    for (const [key,value] of Object.entries(changes)) next.set(key,value);
    setParams(next, { replace: true, preventScrollReset: true });
  }

  const { refresh: reload } = recovery;
  const { refresh } = options;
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

  function invalidate() {
    const next = new URLSearchParams(params);
    for (const key of ['start','length','duration']) next.delete(key);
    setParams(next,{replace:true,preventScrollReset:true});
  }

  async function submit() {
    if (lock.current || !ready || !review || review !== slot || slot.start <= now) return;
    lock.current = true;
    setBusy(true);
    try {
      setCreated(await reserve(slot,now));
      setNotice('');
    } catch (error) {
      invalidate();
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
    invalidate();
    setNotice(reason);
    refresh();
  }

  function restart() {
    setCreated(null);
    setNotice('The temporary reservation expired. Choose an available session.');
    reload();
    refresh();
  }
  const changed = invalid || params.has('unavailable');
  const outside = options.data && !options.data.allowed;
  return { groupRejected, group: params.get('type') === 'group', options, pods, pod, durations, today, lastDate, date, select, schedule:{ ...schedule, refresh }, times, ends, slot, recovery,
    starts: available.map(([minute]) => minute), ready, hold, seconds, busy, review:review === slot ? review : null, setReview, submit, restart,
    notice: outside ? 'Outside the current booking period. Choose a valid session.' : notice || (changed ? 'That date, time or duration is unavailable. Choose a valid session.' : '') };
}
