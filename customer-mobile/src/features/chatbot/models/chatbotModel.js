export const DEFAULT_BRANDING = Object.freeze({
  displayName: 'FitPod Assistant',
  launcherText: 'Ask FitPod',
  subtitle: 'Your Virtual Assistant',
});

export const DEFAULT_WELCOME = 'Welcome to FitPod support.';
export const MAX_QUESTION_LENGTH = 1000;
export const MAX_HISTORY_MESSAGES = 4;
export const MAX_HISTORY_ITEM_LENGTH = 500;
export const MAX_HISTORY_TOTAL_LENGTH = 2000;
export const MAX_VISIBLE_MESSAGES = 16;

export function getAuthenticatedChatbotIdentity(status, user) {
  const userType = user?.userType || user?.user_type;
  if (status !== 'authenticated' || userType !== 'CUSTOMER'
    || user?.id === undefined || user?.id === null || String(user.id).trim() === '') return null;
  return `customer:${String(user.id)}`;
}

const plainText = (value, fallback, maxLength) => typeof value === 'string'
  && value.trim().length > 0 && value.length <= maxLength && !/[<>\u0000-\u001f\u007f]/.test(value)
  ? value.trim() : fallback;

export function mapPublicSettings(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.enabled !== 'boolean') {
    throw new Error('Chatbot settings are unavailable.');
  }
  const suggestedQuestions = data.suggestedQuestions === undefined ? [] : data.suggestedQuestions;
  if (!Array.isArray(suggestedQuestions) || suggestedQuestions.length > 8
    || suggestedQuestions.some((question) => typeof question !== 'string' || !question.trim() || question.length > 160)) {
    throw new Error('Chatbot settings are unavailable.');
  }
  const supportContact = data.supportContact === undefined ? {} : data.supportContact;
  if (!supportContact || typeof supportContact !== 'object' || Array.isArray(supportContact)) {
    throw new Error('Chatbot settings are unavailable.');
  }
  return {
    enabled: data.enabled,
    displayName: plainText(data.displayName, DEFAULT_BRANDING.displayName, 40),
    launcherText: plainText(data.launcherText, DEFAULT_BRANDING.launcherText, 24),
    subtitle: plainText(data.subtitle, DEFAULT_BRANDING.subtitle, 80),
    welcomeMessage: plainText(data.welcomeMessage, DEFAULT_WELCOME, 500),
    suggestedQuestions: suggestedQuestions.filter((question) => !/[<>\u0000-\u001f\u007f]/.test(question)),
    fallbackMessage: plainText(data.fallbackMessage, 'Chat is temporarily unavailable. Please try again later.', 500),
    signInGuidance: plainText(data.signInGuidance, 'Please sign in to your FitPod account for more assistance.', 300),
    supportContact: ['label', 'email', 'phone', 'url'].reduce((result, key) => {
      const value = supportContact[key];
      if (typeof value === 'string' && value.length <= 200 && !/[<>\u0000-\u001f\u007f]/.test(value)) {
        result[key] = value;
      }
      return result;
    }, {}),
  };
}

export function validateQuestion(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Write a question before sending.';
  if (value.length > MAX_QUESTION_LENGTH) return `Keep your question under ${MAX_QUESTION_LENGTH} characters.`;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return 'Remove unsupported characters and try again.';
  return '';
}

export function buildPriorUserHistory(messages) {
  const candidates = (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.role === 'user' && typeof message.text === 'string')
    .slice(-MAX_HISTORY_MESSAGES);
  let total = 0;
  const bounded = [];
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const content = candidates[index].text.trim().slice(0, MAX_HISTORY_ITEM_LENGTH);
    if (!content) continue;
    if (total + content.length > MAX_HISTORY_TOTAL_LENGTH) break;
    bounded.unshift({ role: 'user', content });
    total += content.length;
  }
  return bounded;
}

export function createChatMessage(role, text, outcome = 'answered', now = Date.now()) {
  return { id: `${role}-${now}-${Math.random().toString(36).slice(2, 8)}`, role, text, outcome, timestamp: now };
}

export function createWelcomeMessage(settings, now = Date.now()) {
  return createChatMessage('assistant', settings?.welcomeMessage || DEFAULT_WELCOME, 'welcome', now);
}

export function formatSupportContact(contact = {}) {
  const items = [contact.label, contact.email, contact.phone, contact.url]
    .filter((value) => typeof value === 'string' && value.trim());
  return items.join('\n');
}
