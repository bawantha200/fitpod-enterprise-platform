import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { USER_KEY } from '../config/api';
import {
  clearAuthSession,
  getCurrentUser,
  getStoredAuthToken,
  normalizeUser,
  saveAuthSession,
} from '../services/authSessionService';

const AuthSessionContext = createContext(null);

export const AuthSessionProvider = ({ children }) => {
  const [status, setStatus] = useState('checking');
  const [user, setUser] = useState(null);
  const [startupError, setStartupError] = useState('');

  const initialize = useCallback(async () => {
    setStatus('checking');
    setStartupError('');
    try {
      const token = await getStoredAuthToken();
      if (!token) {
        console.info('[AuthSession] No saved token found during startup.');
        setUser(null);
        setStatus('anonymous');
        return;
      }

      console.info('[AuthSession] Saved token found during startup.');
      const { response, result } = await getCurrentUser(token);
      const userNotFound = response.status === 404 && result.message === 'User not found';
      if (response.status === 401 || response.status === 403 || userNotFound) {
        const reason = response.status === 401
          ? 'the backend rejected the token (HTTP 401)'
          : response.status === 403
            ? 'the backend rejected the account (HTTP 403)'
            : 'the backend confirmed that the token user no longer exists';
        await clearAuthSession(reason);
        setUser(null);
        setStatus('anonymous');
        return;
      }
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message || 'Could not verify your saved session.');
      }

      const currentUser = normalizeUser(result.data);
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(currentUser));
      setUser(currentUser);
      setStatus('authenticated');
      console.info('[AuthSession] Session restored successfully.');
    } catch (error) {
      console.warn('[AuthSession] Session restoration failed; saved token was retained.', error.message);
      setStartupError(error.message || 'Could not verify your saved session.');
      setStatus('unavailable');
    }
  }, []);

  useEffect(() => {
    initialize();
  }, [initialize]);

  const establishSession = useCallback(async (token, nextUser, remember = true) => {
    const normalizedUser = normalizeUser(nextUser);
    await saveAuthSession(token, normalizedUser, remember);
    setUser(normalizedUser);
    setStartupError('');
    setStatus('authenticated');
  }, []);

  const signOut = useCallback(async () => {
    await clearAuthSession('the customer explicitly logged out');
    setUser(null);
    setStartupError('');
    setStatus('anonymous');
  }, []);

  const value = useMemo(() => ({
    status,
    user,
    startupError,
    establishSession,
    signOut,
    retryInitialization: initialize,
  }), [status, user, startupError, establishSession, signOut, initialize]);

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
};

export const useAuthSession = () => {
  const context = useContext(AuthSessionContext);
  if (!context) throw new Error('useAuthSession must be used within AuthSessionProvider');
  return context;
};
