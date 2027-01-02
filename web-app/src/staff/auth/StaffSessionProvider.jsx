import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { StaffSessionContext } from './staffSessionContext';
import { staffRequest } from './staffApi';

const syncKey = 'fitpod.staff.session-event';
const pendingKey = 'fitpod.staff.logout-pending';
const warningMs = 2 * 60_000;

const pendingLogout = () => {
  try { return localStorage.getItem(pendingKey) === 'true'; } catch { return false; }
};

function publish(event) {
  try { localStorage.setItem(syncKey, JSON.stringify({ event, id: window.crypto.randomUUID() })); } catch { /* Focus checks revalidate. */ }
}

function exclusive(work) {
  if (!navigator.locks) throw new Error('This browser does not support secure Staff session coordination.');
  return navigator.locks.request('fitpod.operational-staff.cookie', work);
}

export default function StaffSessionProvider() {
  const [state, setState] = useState({ status: 'checking', session: null });
  const [warning, setWarning] = useState(false);
  const [notice, setNotice] = useState('');
  const operation = useRef(0);
  const blocked = useRef(false);
  const deadline = useRef(0);

  const accept = useCallback((session, generation) => {
    if (generation !== operation.current || blocked.current || pendingLogout()) return;
    const remaining = Date.parse(session.expiresAt) - Date.parse(session.serverNow);
    if (!(remaining > 0)) {
      setState({ status: 'signedOut', session: null });
      return;
    }
    deadline.current = performance.now() + remaining;
    setWarning(remaining <= warningMs);
    setState({ status: 'ready', session });
  }, []);

  const restore = useCallback(async (refresh = false, signedOutNotice = '') => {
    if (blocked.current || pendingLogout()) {
      setState({ status: 'logoutPending', session: null });
      return;
    }
    const generation = ++operation.current;
    try {
      const session = await (refresh
        ? staffRequest('/auth/refresh', { method: 'POST' })
        : staffRequest('/auth/me'));
      accept(session, generation);
    } catch (error) {
      if (generation === operation.current) {
        if (error.status === 401 && signedOutNotice) setNotice(signedOutNotice);
        setState({ status: error.status === 401 ? 'signedOut' : 'unavailable', session: null });
      }
    }
  }, [accept]);

  useEffect(() => {
    void restore(true);
    const onStorage = event => {
      if (event.key === pendingKey && event.newValue === 'true') {
        operation.current++;
        setState({ status: 'logoutPending', session: null });
      }
      if (event.key === syncKey) {
        blocked.current = false;
        void restore();
      }
    };
    const onWake = () => { if (document.visibilityState === 'visible') void restore(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [restore]);

  useEffect(() => {
    if (!state.session) return;
    const tick = () => {
      const remaining = deadline.current - performance.now();
      if (remaining <= 0) {
        setState({ status: 'checking', session: null });
        void restore();
      } else {
        setWarning(remaining <= warningMs);
      }
    };
    const clock = window.setInterval(tick, 1000);
    const refresh = window.setInterval(() => {
      if (document.visibilityState === 'visible') void restore();
    }, 60_000);
    return () => {
      window.clearInterval(clock);
      window.clearInterval(refresh);
    };
  }, [state.session, restore]);

  async function login(credentials) {
    return exclusive(async () => {
      if (pendingLogout()) throw new Error('Finish logging out before logging in again.');
      const generation = ++operation.current;
      const session = await staffRequest('/auth/login', { method: 'POST', body: credentials });
      setNotice('');
      blocked.current = false;
      accept(session, generation);
      // A concurrent focus check may have superseded this request.
      if (generation !== operation.current) void restore();
      publish('signed-in');
    });
  }

  async function logout() {
    blocked.current = true;
    operation.current++;
    setState({ status: 'logoutPending', session: null });
    try {
      localStorage.setItem(pendingKey, 'true');
    } catch { /* Server revocation still applies when confirmed. */ }
    try {
      await exclusive(() => staffRequest('/auth/logout', { method: 'POST' }));
      try { localStorage.removeItem(pendingKey); } catch { /* Session is revoked. */ }
      blocked.current = false;
      publish('signed-out');
      setState({ status: 'signedOut', session: null });
    } catch {
      setState({ status: 'logoutPending', session: null });
    }
  }

  async function continueSession() {
    const generation = ++operation.current;
    try {
      const session = await staffRequest('/auth/activity', { method: 'POST' });
      accept(session, generation);
      publish('continued');
    } catch {
      void restore();
    }
  }

  async function changePassword(fields) {
    return exclusive(async () => {
      if (blocked.current || pendingLogout()) throw new Error('Your Staff session has ended.');
      try {
        await staffRequest('/auth/password', { method: 'POST', body: fields });
      } catch (error) {
        if (error.status === 401) await restore(false, 'Your Staff session has ended. Log in to change your password.');
        throw error;
      }
      operation.current++;
      setNotice('Password updated. Log in again with your new password.');
      setWarning(false);
      setState({ status: 'signedOut', session: null });
      publish('signed-out');
    });
  }

  return (
    <StaffSessionContext.Provider value={{ ...state, notice, warning, login, logout, restore, continueSession, changePassword }}>
      <Outlet />
    </StaffSessionContext.Provider>
  );
}
