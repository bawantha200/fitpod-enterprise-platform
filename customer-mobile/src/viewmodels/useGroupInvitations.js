import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { getReceivedInvitations, subscribeToInvitationResponses } from '../services/groupBookingService';
import { createInvitationPolling, isPendingInvitation, updateReceivedInvitation } from '../utils/groupInvitations';

export function useFocusedInvitationPolling(load, onResume) {
  const polling = useMemo(() => createInvitationPolling(load), [load]);
  useFocusEffect(useCallback(() => {
    const sync = (state) => {
      if (state === 'active') {
        onResume?.();
        polling.resume();
      } else polling.pause();
    };
    const subscription = AppState.addEventListener('change', sync);
    sync(AppState.currentState || 'active');
    return () => { subscription.remove(); polling.pause(); };
  }, [polling, onResume]));
  return polling.refresh;
}

export default function useGroupInvitations() {
  const focused = useIsFocused();
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const revision = useRef(0);
  const load = useCallback(async (signal) => {
    const requestedRevision = revision.current;
    try {
      const rows = await getReceivedInvitations(signal);
      if (signal.aborted || requestedRevision !== revision.current) return;
      const received = Date.now();
      const server = Date.parse(rows[0]?.server_now);
      setSnapshot({ rows, offset: Number.isFinite(server) ? server - received : 0 });
      setNow(received);
      setError('');
    } catch (requestError) {
      if (!signal.aborted) setError(requestError.response?.data?.message || 'Could not load invitations.');
    }
  }, []);
  const syncClock = useCallback(() => setNow(Date.now()), []);
  const refresh = useFocusedInvitationPolling(load, syncClock);
  useEffect(() => subscribeToInvitationResponses((response) => {
    revision.current += 1;
    setSnapshot((previous) => previous && { ...previous, rows: updateReceivedInvitation(previous.rows, response) });
    refresh(true);
  }), [refresh]);

  const serverNow = now + (snapshot?.offset || 0);
  const invitations = snapshot?.rows || [];
  const pending = invitations.filter((invitation) => isPendingInvitation(invitation, serverNow));
  const nextExpiry = pending.length ? Math.min(...pending.map((item) => Date.parse(item.group_deadline || item.hold_expires_at))) : null;
  useEffect(() => {
    if (!focused || nextExpiry === null) return undefined;
    const remaining = nextExpiry - (Date.now() + (snapshot?.offset || 0));
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(remaining, 2147483647)));
    return () => clearTimeout(timer);
  }, [focused, nextExpiry, snapshot]);

  return { invitations, pendingCount: pending.length, now: serverNow, offset: snapshot?.offset || 0, loading: !snapshot && !error, error, refresh };
}
