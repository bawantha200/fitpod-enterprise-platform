'use strict';

const MAX_QUESTION = 1_000;
const MAX_HISTORY_COUNT = 4;
const MAX_HISTORY_ITEM = 500;
const MAX_HISTORY_TOTAL = 2_000;
const MAX_KNOWLEDGE_ITEMS = 3;
const MAX_KNOWLEDGE_TOTAL = 6_000;
const MAX_ANSWER = 800;
const MIN_RELEVANCE = 0.05;
const DEFAULTS = Object.freeze({
  enabled: false,
  displayName: 'FitPod Assistant',
  launcherText: 'Ask FitPod',
  subtitle: 'Your Virtual Assistant',
  welcomeMessage: 'Welcome to FitPod support.',
  suggestedQuestions: Object.freeze([]),
  fallbackMessage: 'I could not find enough approved information to answer that. Please contact FitPod support.',
  signInGuidance: 'Please sign in to your FitPod account to receive further assistance with this topic.',
  supportContact: Object.freeze({}),
});

const serviceError = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const normalize = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const cleanText = (value, maximum) => typeof value === 'string' && value.trim().length > 0
  && value.length <= maximum && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);

const SENSITIVE_PATTERNS = [
  /\b(password|passcode|access code|otp|one[- ]time code|api key|secret|token|card number|cvv|bank account)\b/i,
  /\b(unlock|open)\b.{0,40}\b(pod|door|lock)\b/i,
  /\b(medical|diagnos|injur|treatment|diet plan|nutrition advice|workout plan|fitness advice)\b/i,
  /\b(my|this)\s+(booking|wallet|payment|account|refund)\b/i,
  /\b(my name is|date of birth|birth date|home address|i live at|passport|national id|identity number)\b/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?\d[\d ()-]{8,}\d)\b/,
  /\b(?:\d[ -]?){13,19}\b/,
  /\b\d{4,8}\b/,
];
const isSensitive = (text) => SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));

const mapSettings = (row) => row ? ({
  enabled: row.enabled === true,
  displayName: row.display_name || DEFAULTS.displayName,
  launcherText: row.launcher_text || DEFAULTS.launcherText,
  subtitle: row.subtitle || DEFAULTS.subtitle,
  welcomeMessage: row.welcome_message,
  suggestedQuestions: Array.isArray(row.suggested_questions) ? row.suggested_questions : [],
  fallbackMessage: row.fallback_message,
  signInGuidance: row.sign_in_guidance,
  supportContact: row.support_contact && typeof row.support_contact === 'object' && !Array.isArray(row.support_contact)
    ? row.support_contact : {},
}) : DEFAULTS;

const validateRequest = ({ question, history }) => {
  if (!cleanText(question, MAX_QUESTION)) throw serviceError(400, 'CHATBOT_INVALID_REQUEST', 'The question is invalid.');
  if (history === undefined) history = [];
  if (!Array.isArray(history) || history.length > MAX_HISTORY_COUNT
    || history.some((message) => !message || typeof message !== 'object' || Array.isArray(message)
      || message.role !== 'user' || !cleanText(message.content, MAX_HISTORY_ITEM))) {
    throw serviceError(400, 'CHATBOT_INVALID_REQUEST', 'Conversation context is invalid.');
  }
  const priorUserMessages = history.map((message) => message.content.trim());
  if (priorUserMessages.reduce((sum, message) => sum + message.length, 0) > MAX_HISTORY_TOTAL) {
    throw serviceError(400, 'CHATBOT_INVALID_REQUEST', 'Conversation context is too long.');
  }
  if (isSensitive([question, ...priorUserMessages].join('\n'))) {
    return { question: question.trim(), priorUserMessages, sensitive: true };
  }
  return { question: question.trim(), priorUserMessages, sensitive: false };
};

const createChatbotService = ({ settingsRepository, knowledgeRepository, faqSource = null,
  provider, allowLiveInference = false, rateLimiter = null } = {}) => {
  if (!settingsRepository || !knowledgeRepository) throw new TypeError('Chatbot repositories are required.');

  const getSettings = async () => mapSettings(await settingsRepository.getPublicSettings());
  const fallback = (settings, outcome = 'fallback') => ({ answer: settings.fallbackMessage, outcome });

  const getFaqMatches = async (question, accessLevels) => {
    if (!faqSource || typeof faqSource.search !== 'function') return [];
    const matches = await faqSource.search({ question, accessLevels });
    return Array.isArray(matches) ? matches.filter((item) => item?.approved === true
      && accessLevels.includes(item.accessLevel) && cleanText(item.question, 300)
      && cleanText(item.answer, 4_000)) : [];
  };

  const answerQuestion = async ({ question, history = [], customerId = null } = {}) => {
    const input = validateRequest({ question, history });
    const settings = await getSettings();
    if (!settings.enabled) throw serviceError(503, 'CHATBOT_DISABLED', 'FitPod support chat is temporarily unavailable.');

    const authenticated = typeof customerId === 'string' && customerId.length > 0;
    const accessLevels = authenticated ? ['PUBLIC', 'AUTHENTICATED_CUSTOMER'] : ['PUBLIC'];
    if (input.sensitive) {
      return fallback(settings, 'safe_fallback');
    }

    // Guest restriction detection is deliberately based on generic public-safe topic labels,
    // never on restricted answer text.
    if (!authenticated && /\b(wallet|refunds?|payment|cancel(?:lation)? eligibility|my booking|my account|pod access|access code|group booking details)\b/i.test(input.question)) {
      return { answer: settings.signInGuidance, outcome: 'sign_in_required' };
    }

    const normalizedQuestion = normalize(input.question);
    const [exactKnowledge, faqCandidates] = await Promise.all([
      knowledgeRepository.getExactMatches({ normalizedQuestion, accessLevels }),
      getFaqMatches(input.question, accessLevels),
    ]);
    const exactFaq = faqCandidates.filter((item) => normalize(item.question) === normalizedQuestion);
    const exactMatches = [...exactKnowledge.map((item) => ({ answer: item.answer, question: item.question })),
      ...exactFaq.map((item) => ({ answer: item.answer, question: item.question }))];
    if (exactMatches.length > 20) return fallback(settings, 'conflicting_knowledge');
    if (exactMatches.length) {
      const answers = new Set(exactMatches.map((item) => normalize(item.answer)));
      if (answers.size !== 1) return fallback(settings, 'conflicting_knowledge');
      if (isSensitive(exactMatches[0].answer)) return fallback(settings, 'safe_fallback');
      if (!cleanText(exactMatches[0].answer, MAX_ANSWER)) return fallback(settings, 'safe_fallback');
      return { answer: exactMatches[0].answer.trim(), outcome: 'answered' };
    }

    const knowledgeRows = await knowledgeRepository.searchPublished({ question: input.question, accessLevels });
    const faqRows = faqCandidates;
    const candidates = [
      ...(Array.isArray(knowledgeRows) ? knowledgeRows : []).map((row) => ({ ...row, score: Number(row.rank) })),
      ...faqRows.map((row) => ({ ...row, score: Number(row.rank) })),
    ].filter((row) => Number.isFinite(row.score) && row.score >= MIN_RELEVANCE && cleanText(row.answer, 4_000))
      .sort((a, b) => b.score - a.score || String(a.id || a.sourceReference || a.question).localeCompare(String(b.id || b.sourceReference || b.question)));
    const selected = candidates.slice(0, MAX_KNOWLEDGE_ITEMS);
    if (!selected.length) return fallback(settings, 'insufficient_knowledge');
    if (selected.length > 1 && Math.abs(selected[0].score - selected[1].score) < 0.01
      && normalize(selected[0].answer) !== normalize(selected[1].answer)) {
      return fallback(settings, 'conflicting_knowledge');
    }

    const authorizedKnowledge = [];
    let total = 0;
    for (const entry of selected) {
      const text = `Question: ${entry.question}\nAnswer: ${entry.answer}`;
      if (total + text.length > MAX_KNOWLEDGE_TOTAL) break;
      if (isSensitive(text)) return fallback(settings, 'safe_fallback');
      authorizedKnowledge.push(text);
      total += text.length;
    }
    if (!authorizedKnowledge.length) return fallback(settings, 'insufficient_knowledge');

    // Provider approval is an explicit composition-time switch. Production composition keeps it false
    // until customer-text processing and Free Tier privacy governance are approved.
    if (!allowLiveInference || !provider || typeof provider.generateAnswer !== 'function') {
      return fallback(settings, 'provider_unavailable');
    }
    if (rateLimiter) rateLimiter.consumeProvider();
    try {
      const generated = await provider.generateAnswer({ question: input.question,
        priorUserMessages: input.priorUserMessages, authorizedKnowledge });
      if (!generated || typeof generated.answer !== 'string' || !cleanText(generated.answer, MAX_ANSWER)
        || /<\/?[a-z][^>]*>/i.test(generated.answer) || /\]\(https?:\/\//i.test(generated.answer)) {
        return fallback(settings, 'safe_fallback');
      }
      return { answer: generated.answer.trim(), outcome: 'answered' };
    } catch (error) {
      if (error?.code === 'CHATBOT_RATE_LIMITED') throw serviceError(429, 'CHATBOT_PROVIDER_RATE_LIMITED', 'Chat is temporarily busy. Please try again later.');
      if (error?.code === 'CHATBOT_TIMEOUT') throw serviceError(504, 'CHATBOT_PROVIDER_TIMEOUT', 'Chat did not respond in time. Please try again later.');
      throw serviceError(503, 'CHATBOT_PROVIDER_UNAVAILABLE', 'Chat is temporarily unavailable. Please try again later.');
    }
  };

  return Object.freeze({ getSettings, answerQuestion });
};

module.exports = { createChatbotService, validateRequest, mapSettings, DEFAULTS, MIN_RELEVANCE };
