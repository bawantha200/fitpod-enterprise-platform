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
  const apiRef = useRef(null);
  const requestRef = useRef(null);
  const retryRef = useRef(null);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);

  if (!apiRef.current) apiRef.current = createChatbotApi();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, []);

  useEffect(() => {
    setMessages((current) => current.length === 1 && current[0].outcome === 'welcome'
      ? [createWelcomeMessage(settings)] : current);
  }, [settings.welcomeMessage]);

  const resetConversation = useCallback(() => {
    generationRef.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
    retryRef.current = null;
    setMessages([createWelcomeMessage(settings)]);
    setQuestion('');
    setIsLoading(false);
    setError(null);
    setValidationError('');
  }, [settings]);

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
      const result = await apiRef.current.sendMessage({ question: text, history, authenticated, signal: controller.signal });
      if (mountedRef.current && !controller.signal.aborted && generationRef.current === generation) {
        setMessages((current) => appendBounded(current, createChatMessage('assistant', result.answer, result.outcome)));
        retryRef.current = null;
      }
      return true;
    } catch (failure) {
      if (mountedRef.current && !controller.signal.aborted && generationRef.current === generation) {
        setError({ kind: failure?.kind || 'network', message: failure?.message || 'Chat is temporarily unavailable. Retry when ready.' });
      }
      return false;
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        if (mountedRef.current && generationRef.current === generation) setIsLoading(false);
      }
    }
  }, [authenticated]);

  const sendQuestion = useCallback((value = question) => {
    if (requestRef.current) return false;
    const validation = validateQuestion(value);
    if (validation) {
      setValidationError(validation);
      return false;
    }
    const text = value.trim();
    void runRequest(text, buildPriorUserHistory(messages), true);
    return true;
  }, [messages, question, runRequest]);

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
    sendQuestion,
    retry,
    resetConversation,
  };
}
