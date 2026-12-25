export const MAX_QUESTION_LENGTH = 1000;
export const DEFAULT_CHATBOT_BRANDING = Object.freeze({
  displayName: 'FitPod Assistant',
  launcherText: 'Ask FitPod',
  subtitle: 'Your Virtual Assistant',
});

export function getChatbotBranding(settings) {
  return {
    displayName: typeof settings?.displayName === 'string' && settings.displayName.trim() ? settings.displayName.trim() : DEFAULT_CHATBOT_BRANDING.displayName,
    launcherText: typeof settings?.launcherText === 'string' && settings.launcherText.trim() ? settings.launcherText.trim() : DEFAULT_CHATBOT_BRANDING.launcherText,
    subtitle: typeof settings?.subtitle === 'string' && settings.subtitle.trim() ? settings.subtitle.trim() : DEFAULT_CHATBOT_BRANDING.subtitle,
  };
}

const customerPaths = [
  '/', '/about', '/services', '/our-pod', '/contact', '/faq', '/cafe',
  '/wallet', '/customer', '/cafe-order',
];

export function isCustomerChatRoute(pathname) {
  if (typeof pathname !== 'string') return false;
  return customerPaths.some((base) => pathname === base || (base !== '/' && pathname.startsWith(`${base}/`)));
}

export function customerChatIdentity(token, user) {
  if (!token || user?.userType !== 'CUSTOMER') return 'guest';
  return `customer:${typeof user.id === 'string' ? user.id : 'verified'}`;
}

export function validateChatQuestion(question) {
  if (typeof question !== 'string' || !question.trim()) return 'Write a question before sending.';
  if (question.length > MAX_QUESTION_LENGTH) return `Keep your question under ${MAX_QUESTION_LENGTH} characters.`;
  return '';
}

export function createWelcomeMessage(settings, now = Date.now()) {
  return {
    id: `welcome-${now}`,
    role: 'assistant',
    kind: 'welcome',
    text: typeof settings?.welcomeMessage === 'string' && settings.welcomeMessage.trim()
      ? settings.welcomeMessage : 'Welcome to FitPod support.',
    timestamp: now,
  };
}

export function createMessage(role, text, kind = 'normal', now = Date.now()) {
  return { id: `${role}-${now}-${Math.random().toString(36).slice(2, 8)}`, role, kind, text, timestamp: now };
}
