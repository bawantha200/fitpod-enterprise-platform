import { cafeCartStore } from '../store/cafeCartStore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  cacheRestoredSessionUser,
  clearAuthSession,
  getCurrentUser,
  getStoredAuthToken,
  isAuthSessionRevisionCurrent,
  normalizeUser,
  retryAfterMs,
  revokeAuthSession,
  runAuthSessionChange,
  saveAuthSession,
  subscribeToRejectedSession,
} from '../services/authSessionService';

const AuthSessionContext = createContext(null);

export const IsolatedSessionBoundary = ({ children, establishSession }) => (
  <AuthSessionContext.Provider value={{ establishSession }}>{children}</AuthSessionContext.Provider>
);

export const AuthSessionProvider = ({ children }) => {
  const [status, setStatus] = useState('checking');
  const [user, setUser] = useState(null);
  const [startupError, setStartupError] = useState('');
  const nextStartupAttempt = useRef(0);
  const retrying = useRef(false);

  const initialize = useCallback((isActive = () => true) => runAuthSessionChange(async revision => {
    const isCurrent = () => isActive() && isAuthSessionRevisionCurrent(revision);
    setStatus('checking');
    setStartupError('');
    try {
      const token = await getStoredAuthToken(revision);
      if (!isCurrent()) return;
      if (!token) {
        console.info('[AuthSession] No saved token found during startup.');
        setUser(null);
        setStatus('anonymous');
        return;
      }

      console.info('[AuthSession] Saved token found during startup.');
      const { response, result } = await getCurrentUser(token);
      if (!isCurrent()) return;
      const userNotFound = response.status === 404 && result?.message === 'User not found';
      if (response.status === 401 || response.status === 403 || userNotFound) {
        if (!await clearAuthSession('startup rejected', revision, token, isActive) || !isCurrent()) return;
        setUser(null);
        setStatus('anonymous');
        return;
      }
      if (response.status === 429) {
        nextStartupAttempt.current = Date.now() + retryAfterMs(response);
        setUser(null);
        setStartupError('Too many session checks. Wait a minute and try again.');
        setStatus('unavailable');
        return;
      }
      if (!response.ok || !result?.success || !result.data) {
        throw new Error('Could not verify your saved session.');
      }

      const currentUser = normalizeUser(result.data);
      if (!await cacheRestoredSessionUser(token, currentUser, revision, isActive) || !isCurrent()) return;
      await cafeCartStore.restore(currentUser.id);
      if (!isCurrent()) return;
      setUser(currentUser);
      setStatus('authenticated');
      console.info('[AuthSession] Session restored successfully.');
    } catch {
      if (!isCurrent()) return;
      console.warn('[AuthSession] Session restoration failed.', { operation: 'restore_session' });
      setUser(null);
      setStartupError('Could not verify your saved session. Please try again.');
      setStatus('unavailable');
    }
  }), []);

  useEffect(() => {
    let active = true;
    initialize(() => active);
    return () => { active = false; };
  }, [initialize]);
  useEffect(() => subscribeToRejectedSession(() => {
    setUser(null);
    setStartupError('');
    setStatus('anonymous');
  }), []);
  const retryInitialization = useCallback(async () => {
    if (retrying.current || Date.now() < nextStartupAttempt.current) return;
    retrying.current = true;
    try {
      await initialize();
    } finally {
      retrying.current = false;
    }
  }, [initialize]);

  const establishSession = useCallback((token, nextUser, remember = true, requestedRevision) => runAuthSessionChange(async revision => {
    const normalizedUser = normalizeUser(nextUser);
    try {
      await saveAuthSession(token, normalizedUser, remember, revision);
    } catch {
      if (!isAuthSessionRevisionCurrent(revision)) return;
      const message = 'Could not save your FitPod session. Please try again.';
      setUser(null);
      setStartupError(message);
      setStatus('unavailable');
      throw new Error(message);
    }
    if (!isAuthSessionRevisionCurrent(revision)) return;
    await cafeCartStore.restore(normalizedUser.id);
    if (!isAuthSessionRevisionCurrent(revision)) return;
    setUser(normalizedUser);
    setStartupError('');
    setStatus('authenticated');
  }, requestedRevision), []);

  const signOut = useCallback(() => runAuthSessionChange(async revision => {
    let token;
    try {
      token = await getStoredAuthToken(revision, { migrate: false });
    } catch {
      if (!isAuthSessionRevisionCurrent(revision)) return;
      throw new Error('Could not read your saved FitPod session. Please try again.');
    }
    if (!isAuthSessionRevisionCurrent(revision)) return;
    await revokeAuthSession(token);
    if (!isAuthSessionRevisionCurrent(revision)) return;
    try {
      await cafeCartStore.forget().catch(() => {});
      await clearAuthSession('the customer explicitly logged out', revision);
    } finally {
      if (isAuthSessionRevisionCurrent(revision)) {
        setUser(null);
        setStartupError('');
        setStatus('anonymous');
      }
    }
  }), []);

  const value = useMemo(() => ({
    status,
    user,
    startupError,
    establishSession,
    signOut,
    retryInitialization,
  }), [status, user, startupError, establishSession, signOut, retryInitialization]);

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
};

export const useAuthSession = () => {
  const context = useContext(AuthSessionContext);
  if (!context) throw new Error('useAuthSession must be used within AuthSessionProvider');
  return context;
};
