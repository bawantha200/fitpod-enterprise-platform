import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildPriorUserHistory,
  createChatMessage,
  createWelcomeMessage,
  MAX_VISIBLE_MESSAGES,
  validateQuestion,
} from '../models/chatbotModel';
import { createChatbotApi } from '../services/chatbotApi';

const appendBounded = (messages, message) => [...messages, message].slice(-MAX_VISIBLE_MESSAGES);

export default function useChatbotViewModel(settings, authenticated) {
  const [messages, setMessages] = useState(() => [createWelcomeMessage(settings)]);
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [validationError, setValidationError] = useState('');
  const [ageSessionId, setAgeSessionId] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [ageExpiresAt, setAgeExpiresAt] = useState(0);
  const [isConfirmingAge, setIsConfirmingAge] = useState(false);
  const [ageError, setAgeError] = useState('');
  const ageSessionRef = useRef('');
  const ageAttempt = useRef(0);
  const apiRef = useRef(null);
  const requestRef = useRef(null);
  const retryRef = useRef(null);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);

  if (!apiRef.current) apiRef.current = createChatbotApi();

  const clearAgeConfirmation = useCallback((revoke = true) => {
    ageAttempt.current += 1;
    const previousSessionId = ageSessionRef.current;
    ageSessionRef.current = '';
    setAgeSessionId('');
    setAgeConfirmed(false);
    setAgeExpiresAt(0);
    setIsConfirmingAge(false);
    if (revoke && previousSessionId) {
      void apiRef.current.revokeAgeSession({ sessionId: previousSessionId, authenticated }).catch(() => {});
    }
  }, [authenticated]);

  const confirmAge = useCallback(async () => {
    if (isConfirmingAge || ageSessionId) return false;
    const attempt = ++ageAttempt.current;
    const current = () => mountedRef.current && ageAttempt.current === attempt;
    setIsConfirmingAge(true);
    setAgeError('');
    let sessionId = '';
    try {
      const created = await apiRef.current.startAgeSession({ authenticated });
      sessionId = created?.sessionId;
      if (typeof sessionId !== 'string' || !sessionId) throw new Error('Age confirmation could not be started.');
      if (!current()) {
        void apiRef.current.revokeAgeSession({ sessionId, authenticated }).catch(() => {});
        return false;
      }
      ageSessionRef.current = sessionId;
      const confirmed = await apiRef.current.confirmAgeSession({ sessionId, authenticated });
      const expiresAt = Date.parse(confirmed?.expiresAt);
      if (confirmed?.confirmed !== true || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        throw new Error('Age confirmation could not be verified.');
      }
      if (!current()) return false;
      setAgeSessionId(sessionId);
      setAgeConfirmed(true);
      setAgeExpiresAt(expiresAt);
      return true;
    } catch (failure) {
      if (!current()) return false;
      if (sessionId) void apiRef.current.revokeAgeSession({ sessionId, authenticated }).catch(() => {});
      ageSessionRef.current = '';
      if (mountedRef.current) setAgeError(failure?.message || 'Age confirmation could not be verified. Try again.');
      return false;
    } finally {
      if (current()) setIsConfirmingAge(false);
    }
  }, [ageSessionId, authenticated, isConfirmingAge]);

  useEffect(() => {
    if (!ageSessionId || !ageExpiresAt) return undefined;
    const timeout = setTimeout(() => {
      clearAgeConfirmation();
      setAgeError('Your temporary age confirmation expired. Please confirm again.');
    }, Math.max(0, ageExpiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [ageExpiresAt, ageSessionId, clearAgeConfirmation]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      requestRef.current?.abort();
      requestRef.current = null;
      if (ageSessionRef.current) {
        void apiRef.current.revokeAgeSession({ sessionId: ageSessionRef.current, authenticated }).catch(() => {});
        ageSessionRef.current = '';
      }
    };
  }, [authenticated]);

  useEffect(() => {
    setMessages((current) => current.length === 1 && current[0].outcome === 'welcome'
      ? [createWelcomeMessage(settings)] : current);
  }, [settings.welcomeMessage]);

  const resetConversation = useCallback(() => {
    if (isConfirmingAge) clearAgeConfirmation();
    setAgeError('');
    generationRef.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
    retryRef.current = null;
    setMessages([createWelcomeMessage(settings)]);
    setQuestion('');
    setIsLoading(false);
    setError(null);
    setValidationError('');
  }, [settings, isConfirmingAge, clearAgeConfirmation]);

  const runRequest = useCallback(async (text, history, appendQuestion) => {
    if (requestRef.current) return false;
    const controller = new AbortController();
    const generation = generationRef.current;
    requestRef.current = controller;
    retryRef.current = { text, history };
    setQuestion('');
    setValidationError('');
    setError(null);
    if (appendQuestion) setMessages((current) => appendBounded(current, createChatMessage('user', text)));
    setIsLoading(true);
    try {
      if (!ageSessionId || ageExpiresAt <= Date.now()) {
        clearAgeConfirmation();
        setAgeError('Your temporary age confirmation expired. Please confirm again.');
        return false;
      }
      const result = await apiRef.current.sendMessage({ question: text, history, ageSessionId, authenticated, signal: controller.signal });
      if (mountedRef.current && !controller.signal.aborted && generationRef.current === generation) {
        setMessages((current) => appendBounded(current, createChatMessage('assistant', result.answer, result.outcome)));
        retryRef.current = null;
      }
      return true;
    } catch (failure) {
      if (mountedRef.current && !controller.signal.aborted && generationRef.current === generation) {
        if (failure?.kind === 'age_confirmation_required') {
          clearAgeConfirmation();
          setAgeError('Your temporary age confirmation is no longer valid. Please confirm again.');
          return false;
        }
        setError({ kind: failure?.kind || 'network', message: failure?.message || 'Chat is temporarily unavailable. Retry when ready.' });
      }
      return false;
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        if (mountedRef.current && generationRef.current === generation) setIsLoading(false);
      }
    }
  }, [ageExpiresAt, ageSessionId, authenticated, clearAgeConfirmation]);

  const sendQuestion = useCallback((value = question) => {
    if (!ageSessionId || ageExpiresAt <= Date.now()) return false;
    if (requestRef.current) return false;
    const validation = validateQuestion(value);
    if (validation) {
      setValidationError(validation);
      return false;
    }
    const text = value.trim();
    void runRequest(text, buildPriorUserHistory(messages), true);
    return true;
  }, [ageExpiresAt, ageSessionId, messages, question, runRequest]);

  const retry = useCallback(() => {
    if (!retryRef.current || requestRef.current) return false;
    return runRequest(retryRef.current.text, retryRef.current.history, false);
  }, [runRequest]);

  return {
    messages,
    question,
    setQuestion: (value) => {
      setQuestion(value.slice(0, 1000));
      if (validationError) setValidationError('');
    },
    isLoading,
    error,
    validationError,
    ageConfirmed,
    isConfirmingAge,
    ageError,
    confirmAge,
    clearAgeConfirmation,
    sendQuestion,
    retry,
    resetConversation,
  };
}
