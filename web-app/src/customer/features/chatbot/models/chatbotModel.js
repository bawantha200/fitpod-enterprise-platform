export const MAX_QUESTION_LENGTH = 1000;
export const DEFAULT_CHATBOT_BRANDING = Object.freeze({
  displayName: 'FitPod Assistant',
  launcherText: 'Ask FitPod',
  subtitle: 'Your Virtual Assistant',
});

export const CHATBOT_LAUNCHER_POSITION_KEY = 'fitpod_chatbot_launcher_position_v1';
export const CHATBOT_LAUNCHER_DRAG_THRESHOLD = 6;

export function clampChatbotLauncherPosition(position, { width, height, buttonWidth, buttonHeight, insets = {}, gap = 16 }) {
  const minX = Math.max(gap, Number(insets.left) || 0);
  const minY = Math.max(gap, Number(insets.top) || 0);
  const maxX = Math.max(minX, width - buttonWidth - Math.max(gap, Number(insets.right) || 0));
  const maxY = Math.max(minY, height - buttonHeight - Math.max(gap, Number(insets.bottom) || 0));
  return {
    x: Math.max(minX, Math.min(Number(position?.x) || 0, maxX)),
    y: Math.max(minY, Math.min(Number(position?.y) || 0, maxY)),
  };
}

export function defaultChatbotLauncherPosition(bounds) {
  return clampChatbotLauncherPosition({
    x: bounds.width - bounds.buttonWidth - Math.max(16, Number(bounds.insets?.right) || 0),
    y: bounds.height - bounds.buttonHeight - Math.max(16, Number(bounds.insets?.bottom) || 0),
  }, bounds);
}

export function snapChatbotLauncherToEdge(position, bounds) {
  const clamped = clampChatbotLauncherPosition(position, bounds);
  const left = Math.max(bounds.gap || 16, Number(bounds.insets?.left) || 0);
  const right = Math.max(left, bounds.width - bounds.buttonWidth - Math.max(bounds.gap || 16, Number(bounds.insets?.right) || 0));
  return { ...clamped, x: clamped.x - left <= right - clamped.x ? left : right };
}

export function hasChatbotLauncherDragExceededThreshold(dx, dy, threshold = CHATBOT_LAUNCHER_DRAG_THRESHOLD) {
  return Math.hypot(dx, dy) >= threshold;
}

export function parseChatbotLauncherPositionPreference(value, bounds) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    if (!parsed || !Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    return clampChatbotLauncherPosition(parsed, bounds);
  } catch {
    return null;
  }
}

export function avoidChatbotLauncherOverlap(position, bounds, obstacle, gap = 12) {
  const base = clampChatbotLauncherPosition(position, bounds);
  if (!obstacle || ![obstacle.left, obstacle.top, obstacle.right, obstacle.bottom].every(Number.isFinite)) return base;
  const collides = (point) => point.x < obstacle.right + gap
    && point.x + bounds.buttonWidth > obstacle.left - gap
    && point.y < obstacle.bottom + gap
    && point.y + bounds.buttonHeight > obstacle.top - gap;
  if (!collides(base)) return base;
  const candidates = [
    { x: obstacle.left - bounds.buttonWidth - gap, y: base.y },
    { x: obstacle.right + gap, y: base.y },
    { x: base.x, y: obstacle.top - bounds.buttonHeight - gap },
    { x: base.x, y: obstacle.bottom + gap },
  ].map((point) => clampChatbotLauncherPosition(point, bounds)).filter((point) => !collides(point));
  if (!candidates.length) return base;
  return candidates.sort((a, b) => ((a.x - base.x) ** 2 + (a.y - base.y) ** 2)
    - ((b.x - base.x) ** 2 + (b.y - base.y) ** 2))[0];
}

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
