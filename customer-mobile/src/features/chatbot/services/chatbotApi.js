import apiClient from '../../../services/api/apiClient';
import { mapPublicSettings } from '../models/chatbotModel';

export class ChatbotApiError extends Error {
  constructor(kind, message, status = null) {
    super(message);
    this.name = 'ChatbotApiError';
    this.kind = kind;
    this.status = status;
  }
}

const friendlyError = (status) => {
  if (status === 400 || status === 413) return ['input', 'That message could not be accepted. Check its length and try again.'];
  if (status === 401 || status === 403) return ['authentication', 'Your sign-in could not be verified. Sign in again before retrying.'];
  if (status === 429) return ['limited', 'You have reached the chat request limit. Try again later.'];
  if (status === 504) return ['timeout', 'The assistant took too long to respond. You can retry.'];
  if (status === 503) return ['unavailable', 'Chat is temporarily unavailable. You can retry later.'];
  return ['network', 'Chat could not connect. Check your connection and retry.'];
};

export function createChatbotApi(client = apiClient) {
  const request = async (operation) => {
    try {
      const response = await operation();
      const payload = response?.data;
      if (payload?.success !== true || !payload.data || typeof payload.data !== 'object') {
        throw new ChatbotApiError('response', 'Chat is temporarily unavailable.');
      }
      return payload.data;
    } catch (error) {
      if (error instanceof ChatbotApiError) throw error;
      const status = error?.response?.status;
      const [kind, message] = friendlyError(status);
      throw new ChatbotApiError(kind, message, status || null);
    }
  };

  return Object.freeze({
    async getSettings({ authenticated = false, signal } = {}) {
      const data = await request(() => client.get('/chatbot/settings', {
        signal,
        skipAuth: !authenticated,
        sessionRequiredMessage: authenticated ? 'Please sign in again to use chat.' : undefined,
      }));
      return mapPublicSettings(data);
    },
    async sendMessage({ question, history = [], authenticated = false, signal } = {}) {
      const data = await request(() => client.post('/chatbot/messages', { question, history }, {
        signal,
        timeout: 12000,
        skipAuth: !authenticated,
        sessionRequiredMessage: authenticated ? 'Please sign in again to use chat.' : undefined,
      }));
      if (typeof data.answer !== 'string' || !data.answer.trim()
        || !['answered', 'fallback', 'safe_fallback', 'sign_in_required', 'insufficient_knowledge', 'conflicting_knowledge', 'provider_unavailable'].includes(data.outcome)) {
        throw new ChatbotApiError('response', 'Chat returned an unexpected response.');
      }
      return { answer: data.answer, outcome: data.outcome };
    },
  });
}

export default createChatbotApi();
