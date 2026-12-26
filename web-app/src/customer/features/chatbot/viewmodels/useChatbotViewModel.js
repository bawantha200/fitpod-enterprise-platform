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
  const activeRequest = useRef(null);
  const identity = useRef(identityKey);
  const retryRef = useRef(null);
  const mounted = useRef(true);

  const resetConversation = useCallback(() => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    retryRef.current = null;
    setMessages([createWelcomeMessage(settings)]);
    setQuestion('');
    setIsLoading(false);
    setError('');
    setValidationError('');
  }, [settings]);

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
      if (event.key === 'fitpod_token' || event.key === 'fitpod_user' || event.key === null) resetConversation();
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [resetConversation]);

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
      const response = await api.sendMessage({ question: text, history, signal: controller.signal });
      if (mounted.current && !controller.signal.aborted) {
        setMessages((current) => appendMessage(current, createMessage('assistant', response.answer, response.outcome || 'normal')));
        retryRef.current = null;
      }
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        setError(failure?.message || 'The assistant could not complete that request. Try again.');
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        if (mounted.current) setIsLoading(false);
      }
    }
  }, [api, messages]);

  const sendQuestion = useCallback((text = question) => {
    if (activeRequest.current) return false;
    const validation = validateChatQuestion(text);
    if (validation) {
      setValidationError(validation);
      return false;
    }
    void runRequest(text.trim());
    return true;
  }, [question, runRequest]);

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
    sendQuestion,
    retry,
    resetConversation,
    suggestions: Array.isArray(settings?.suggestedQuestions) ? settings.suggestedQuestions : [],
    supportContact: settings?.supportContact || {},
  };
}
