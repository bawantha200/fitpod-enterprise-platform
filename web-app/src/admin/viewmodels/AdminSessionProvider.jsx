import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { createAdminSession } from '../models/adminSession.js';
import { adminPersistentMode, adminPersistentProtocol } from '../models/adminAuthApi.js';
import { createAdminPersistentSession } from '../models/adminPersistentSession.js';
import { createAdminBrowserSession } from '../models/adminBrowserSession.js';
import AdminSessionWarning from '../views/components/AdminSessionWarning.jsx';
import { trackAdminForegroundActivity } from './adminActivityTracker.js';
import { AdminSessionContext } from './adminSessionContext.js';

const sharedProtocol = adminPersistentMode && adminPersistentProtocol !== 'tab-v1';

export default function AdminSessionProvider() {
  const [session] = useState(() => {
    if (sharedProtocol) return createAdminBrowserSession({ protocol: adminPersistentProtocol });
    return adminPersistentMode ? createAdminPersistentSession() : createAdminSession();
  });
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const { key } = useLocation();

  useLayoutEffect(() => {
    session.checkExpiry();
  }, [session, key]);

  useEffect(() => {
    if (adminPersistentMode) session.start();
    const checkVisible = () => {
      if (!sharedProtocol || document.visibilityState === 'visible') session.checkExpiry(sharedProtocol);
    };
    const pageHidden = event => {
      if (adminPersistentMode && event.persisted) session.stop();
    };
    const pageShown = event => {
      if (adminPersistentMode && event.persisted) {
        session.stop();
        session.start();
      } else checkVisible();
    };
    window.addEventListener('focus', checkVisible);
    window.addEventListener('pagehide', pageHidden);
    window.addEventListener('pageshow', pageShown);
    document.addEventListener('visibilitychange', checkVisible);
    const untrack = adminPersistentMode ? trackAdminForegroundActivity(document, session.reportActivity) : undefined;
    const monitor = adminPersistentMode ? window.setInterval(session.tick, 1000) : undefined;
    return () => {
      window.removeEventListener('focus', checkVisible);
      window.removeEventListener('pagehide', pageHidden);
      window.removeEventListener('pageshow', pageShown);
      document.removeEventListener('visibilitychange', checkVisible);
      untrack?.();
      if (adminPersistentMode) {
        window.clearInterval(monitor);
        session.stop();
      } else session.signOutLocally();
    };
  }, [session]);

  useEffect(() => {
    if (snapshot.expiresAt === undefined) return;
    let timer;
    const schedule = () => {
      const delay = snapshot.expiresAt - Date.now();
      if (delay <= 0) session.checkExpiry();
      else timer = window.setTimeout(schedule, delay);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [session, snapshot.expiresAt]);

  return (
    <AdminSessionContext.Provider value={{ session, snapshot }}>
      <Outlet />
      {snapshot.status === 'expiring' && <AdminSessionWarning snapshot={snapshot} session={session} />}
    </AdminSessionContext.Provider>
  );
}
