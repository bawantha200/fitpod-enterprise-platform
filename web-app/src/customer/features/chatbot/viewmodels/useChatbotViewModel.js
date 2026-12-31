import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createMessage, createWelcomeMessage, validateChatQuestion } from '../models/chatbotModel';
import { createCustomerChatbotApi } from '../services/chatbotApi';
import apiClient from '../../../../shared/services/api/apiClient.js';

const appendMessage = (current, message) => [...current, message].slice(-20);

export default function useChatbotViewModel(identityKey, settings) {
  const api = useMemo(() => createCustomerChatbotApi(apiClient), []);
  const [messages, setMessages] = useState(() => [createWelcomeMessage(settings)]);
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [validationError, setValidationError] = useState('');
  const [ageSessionId, setAgeSessionId] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [ageExpiresAt, setAgeExpiresAt] = useState(0);
  const [isConfirmingAge, setIsConfirmingAge] = useState(false);
  const [ageError, setAgeError] = useState('');
  const ageSessionRef = useRef('');
  const ageAttempt = useRef(0);
  const activeRequest = useRef(null);
  const identity = useRef(identityKey);
  const retryRef = useRef(null);
  const mounted = useRef(true);

  const clearAgeConfirmation = useCallback((revoke = true) => {
    ageAttempt.current += 1;
    const previousSessionId = ageSessionRef.current;
    ageSessionRef.current = '';
    setAgeSessionId('');
    setAgeConfirmed(false);
    setAgeExpiresAt(0);
    setIsConfirmingAge(false);
    if (revoke && previousSessionId) void api.revokeAgeSession(previousSessionId).catch(() => {});
  }, [api]);

  const confirmAge = useCallback(async () => {
    if (isConfirmingAge || ageSessionId) return false;
    const attempt = ++ageAttempt.current;
    const current = () => mounted.current && ageAttempt.current === attempt;
    setIsConfirmingAge(true);
    setAgeError('');
    let sessionId = '';
    try {
      const created = await api.startAgeSession();
      sessionId = created?.sessionId;
      if (typeof sessionId !== 'string' || !sessionId) throw new Error('Age confirmation could not be started.');
      if (!current()) {
        void api.revokeAgeSession(sessionId).catch(() => {});
        return false;
      }
      ageSessionRef.current = sessionId;
      const confirmed = await api.confirmAgeSession({ sessionId });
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
      if (sessionId) void api.revokeAgeSession(sessionId).catch(() => {});
      ageSessionRef.current = '';
      if (mounted.current) setAgeError(failure?.message || 'Age confirmation could not be verified. Try again.');
      return false;
    } finally {
      if (current()) setIsConfirmingAge(false);
    }
  }, [ageSessionId, api, isConfirmingAge]);

  useEffect(() => () => {
    mounted.current = false;
    if (ageSessionRef.current) void api.revokeAgeSession(ageSessionRef.current).catch(() => {});
    ageSessionRef.current = '';
  }, [api]);

  useEffect(() => {
    if (!ageSessionId || !ageExpiresAt) return undefined;
    const timeout = setTimeout(() => {
      clearAgeConfirmation();
      setAgeError('Your temporary age confirmation expired. Please confirm again.');
    }, Math.max(0, ageExpiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [ageExpiresAt, ageSessionId, clearAgeConfirmation]);

  const resetConversation = useCallback(() => {
    if (isConfirmingAge) clearAgeConfirmation();
    setAgeError('');
    activeRequest.current?.abort();
    activeRequest.current = null;
    retryRef.current = null;
    setMessages([createWelcomeMessage(settings)]);
    setQuestion('');
    setIsLoading(false);
    setError('');
    setValidationError('');
  }, [settings, isConfirmingAge, clearAgeConfirmation]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (identity.current !== identityKey) {
      identity.current = identityKey;
      resetConversation();
    }
  }, [identityKey, resetConversation]);

  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key === 'fitpod_token' || event.key === 'fitpod_user' || event.key === null) {
        resetConversation();
        clearAgeConfirmation();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [clearAgeConfirmation, resetConversation]);

  const runRequest = useCallback(async (text, appendQuestion = true) => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    if (appendQuestion) setMessages((current) => appendMessage(current, createMessage('user', text)));
    setQuestion('');
    setValidationError('');
    setError('');
    setIsLoading(true);
    retryRef.current = { text };
    try {
      const previous = messages.filter((message) => message.role === 'user');
      const history = (appendQuestion ? previous : previous.slice(0, -1)).slice(-4)
        .map((message) => ({ role: 'user', content: message.text }));
      if (!ageSessionId || ageExpiresAt <= Date.now()) {
        clearAgeConfirmation();
        setAgeError('Your temporary age confirmation expired. Please confirm again.');
        return;
      }
      const response = await api.sendMessage({ question: text, history, ageSessionId, signal: controller.signal });
      if (mounted.current && !controller.signal.aborted) {
        setMessages((current) => appendMessage(current, createMessage('assistant', response.answer, response.outcome || 'normal')));
        retryRef.current = null;
      }
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        if (failure?.kind === 'age_confirmation_required') {
          clearAgeConfirmation(false);
          setAgeError('Your temporary age confirmation is no longer valid. Please confirm again.');
          return;
        }
        setError(failure?.message || 'The assistant could not complete that request. Try again.');
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        if (mounted.current) setIsLoading(false);
      }
    }
  }, [ageExpiresAt, ageSessionId, api, clearAgeConfirmation, messages]);

  const sendQuestion = useCallback((text = question) => {
    if (!ageSessionId || ageExpiresAt <= Date.now()) return false;
    if (activeRequest.current) return false;
    const validation = validateChatQuestion(text);
    if (validation) {
      setValidationError(validation);
      return false;
    }
    void runRequest(text.trim());
    return true;
  }, [ageExpiresAt, ageSessionId, question, runRequest]);

  const retry = useCallback(() => {
    if (!retryRef.current || activeRequest.current) return;
    void runRequest(retryRef.current.text, false);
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
    suggestions: Array.isArray(settings?.suggestedQuestions) ? settings.suggestedQuestions : [],
    supportContact: settings?.supportContact || {},
  };
}
