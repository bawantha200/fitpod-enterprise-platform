import apiClient from '../../../../shared/services/api/apiClient.js';

export class CustomerChatbotApiError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status; }
}

const unwrap = (response) => {
  const payload = response?.data;
  if (payload?.success !== true || !payload.data || typeof payload.data !== 'object') {
    throw new CustomerChatbotApiError('response', 'Chat is temporarily unavailable. Try again.', response?.status);
  }
  return payload.data;
};

export function createCustomerChatbotApi(client = apiClient) {
  const send = async (operation) => {
    try { return unwrap(await operation()); }
    catch (cause) {
      if (cause instanceof CustomerChatbotApiError) throw cause;
      const status = cause?.response?.status;
      if (cause?.response?.data?.data?.code === 'CHATBOT_AGE_CONFIRMATION_REQUIRED') {
        throw new CustomerChatbotApiError('age_confirmation_required',
          'Please confirm that you are 18 or older to continue using chat.', status);
      }
      const kind = status === 400 || status === 413 ? 'input'
        : status === 401 || status === 403 ? 'authentication'
          : status === 429 ? 'limited'
            : status === 504 ? 'timeout'
              : status === 503 ? 'unavailable' : 'network';
      const message = kind === 'input' ? 'That message is too long or could not be accepted.'
        : kind === 'authentication' ? 'Your sign-in could not be verified. Sign in again or continue as a guest.'
          : kind === 'limited' ? 'You have reached the chat request limit. Try again later.'
            : kind === 'timeout' ? 'The assistant took too long to respond. Try again.'
              : 'Chat is temporarily unavailable. Try again later.';
      throw new CustomerChatbotApiError(kind, message, status);
    }
  };
  return {
    getSettings: (signal) => send(() => client.get('/chatbot/settings', { signal })),
    startAgeSession: (signal) => send(() => client.post('/chatbot/age-confirmation/sessions', {}, { signal })),
    confirmAgeSession: ({ sessionId, signal }) => send(() => client.post(
      `/chatbot/age-confirmation/sessions/${encodeURIComponent(sessionId)}/confirm`, { confirmed: true }, { signal })),
    revokeAgeSession: (sessionId) => send(() => client.delete(
      `/chatbot/age-confirmation/sessions/${encodeURIComponent(sessionId)}`)),
    sendMessage: ({ question, history, ageSessionId, signal }) => send(() => client.post(
      '/chatbot/messages', { question, history, ageSessionId }, { signal, timeout: 12_000 })),
  };
}
