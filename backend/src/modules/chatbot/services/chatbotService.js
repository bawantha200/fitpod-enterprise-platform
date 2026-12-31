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
const normalizeText = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const normalizeQuestion = (value) => normalizeText(value).replace(/[?!.]+$/u, '').trim();
const cleanText = (value, maximum) => typeof value === 'string' && value.trim().length > 0
  && value.length <= maximum && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);

const SENSITIVE_PATTERNS = [
  /\b(password|passcode|access code|otp|one[- ]time code|api key|secret|token|card number|cvv|bank account)\b/i,
  /\b(unlock|open)\b.{0,40}\b(pod|door|lock)\b/i,
  /\b(medical|diagnos|injur|treatment|diet plan|nutrition advice|workout plan|fitness advice)\b/i,
  /\b(my|this)\s+(booking|payment|account|refund)\b/i,
  /\b(my name is|date of birth|birth date|home address|i live at|passport|national id|identity number)\b/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?\d[\d ()-]{8,}\d)\b/,
  /\b(?:\d[ -]?){13,19}\b/,
  /\b\d{4,8}\b/,
];
const isSensitive = (text) => SENSITIVE_PATTERNS.some((pattern) => pattern.test(text.normalize('NFKC')));
const PERSONALIZED_PATTERNS = [
  /\b(?:my|mine|our|this|that)\s+(?:booking|reservation|refund|payment|account|order)\b/i,
  /\b(?:my|mine|our|this)\s+wallet\s+(?:transactions?|activity)\b/i,
  /\b(?:status|details|history|balance|eligibility)\b.{0,50}\b(?:booking|reservation|refund|payment|wallet|account)\b/i,
  /\b(?:booking|reservation|payment|refund)\s*(?:id|number|#)\s*[:#-]?\s*[a-z0-9-]{3,}\b/i,
];

const PERSONAL_WALLET_BALANCE_PATTERNS = [
  /^(?:my|our)\s+(?:current\s+)?(?:fitpod\s+)?wallet\s+balance$/i,
  /^(?:(?:what(?: is|'s)|show|check|tell me|give me)\s+(?:my|our)\s+(?:current\s+)?(?:fitpod\s+)?wallet\s+balance|(?:can you|please)\s+(?:show|check|tell me)\s+(?:my|our)\s+(?:current\s+)?(?:fitpod\s+)?wallet\s+balance)$/i,
  /^how much(?: money)? is (?:in|on) (?:my|our|the) (?:fitpod\s+)?wallet$/i,
  /^what(?: is|'s) (?:my|our) current balance$/i,
];

const classifyPersonalWalletBalance = (question) => {
  if (typeof question !== 'string') return false;
  const normalizedQuestion = normalizeQuestion(question);
  return PERSONAL_WALLET_BALANCE_PATTERNS.some((pattern) => pattern.test(normalizedQuestion));
};

const containsPersonalWalletBalanceRequest = (question) => typeof question === 'string'
  && /\b(?:my|our)\s+(?:current\s+)?(?:fitpod\s+)?wallet\s+balance\b/i.test(normalizeQuestion(question));

const PUBLIC_INTENT_PROMPTS = Object.freeze([
  { intent: 'general_fitpod', pattern: /\b(?:what is fitpod|what does fitpod (?:offer|do)|can you explain fitpod|tell me about fitpod|explain fitpod|about fitpod|fitpod services|general fitpod information)\b/i,
    prompt: 'Answer the general FitPod information question using only the approved public knowledge supplied.' },
  { intent: 'facilities', pattern: /\b(?:facilit(?:y|ies)|locker|lockers|gym pod|pod facilities|equipment)\b/i,
    prompt: 'Answer the public question about FitPod facilities using only the approved public knowledge supplied.' },
  { intent: 'booking_history_guidance', pattern: /\b(?:booking|bookings|reservation|reservations)\b.{0,45}\b(?:history|previous|past|old|view|see|find|show)\b|\b(?:history|previous|past|old)\b.{0,45}\b(?:booking|bookings|reservation|reservations)\b/i,
    prompt: 'Explain how a customer can view booking history using only the approved public knowledge supplied. Do not retrieve or disclose any customer booking records.' },
  { intent: 'booking', pattern: /\b(?:book|booking|reserve|reservation|schedule)\b/i,
    prompt: 'Answer the general public booking-instructions question using only the approved public knowledge supplied.' },
  { intent: 'wallet_top_up', pattern: /\b(?:top[- ]?up|add money|add funds|reload (?:my )?wallet)\b/i,
    prompt: 'Explain the general wallet top-up steps using only the approved public knowledge supplied. Do not discuss a customer balance or transaction.' },
  { intent: 'wallet_guidance', pattern: /\b(?:wallet section|where can i find (?:the )?wallet|where is (?:the )?wallet|how do i check (?:my )?wallet balance|how can i check (?:my )?wallet balance)\b/i,
    prompt: 'Answer the general instructions for finding or checking the Wallet section using only the approved knowledge supplied. Never retrieve or state a personal balance.' },
  { intent: 'pricing', pattern: /\b(?:price|pricing|cost|fee|how much|rate|rates)\b/i,
    prompt: 'Answer the public pricing question using only the approved public knowledge supplied.' },
  { intent: 'cancellation_refund', pattern: /\b(?:cancel|cancellation|refund|refunds)\b/i,
    prompt: 'Answer the public cancellation or refund policy question using only the approved public knowledge supplied.' },
  { intent: 'cafe', pattern: /\b(?:caf[eé]|coffee|menu|food)\b/i,
    prompt: 'Answer the public Cafe information question using only the approved public knowledge supplied.' },
  { intent: 'friends', pattern: /\b(?:friend|friends|friend request)\b/i,
    prompt: 'Explain how to find or add a friend using only the approved public knowledge supplied. Do not send a request or change an account.' },
  { intent: 'profile_guidance', pattern: /\b(?:profile|edit my details|change my details|update my details)\b/i,
    prompt: 'Answer the general customer profile guidance question using only the approved public knowledge supplied. Do not change customer information.' },
  { intent: 'business_location_contact', pattern: /\b(?:where is fitpod|fitpod location|fitpod address|address of fitpod|contact (?:number|details)|phone number|telephone number|how can i contact fitpod)\b/i,
    prompt: 'Answer the public FitPod location or contact question using only the approved public knowledge supplied. Do not invent contact details.' },
  { intent: 'registration', pattern: /\b(?:register|registration|sign[- ]?up|create (?:an? )?account|account registration)\b/i,
    prompt: 'Answer the general account registration guidance question using only the approved public knowledge supplied.' },
]);

const classifyPublicIntent = (question) => {
  if (typeof question !== 'string' || isSensitive(question)
    || PERSONALIZED_PATTERNS.some((pattern) => pattern.test(question))) return null;
  const normalizedQuestion = normalizeQuestion(question);
  let matches = PUBLIC_INTENT_PROMPTS.filter(({ pattern }) => pattern.test(normalizedQuestion));
  if (matches.some(({ intent }) => intent === 'booking_history_guidance')) {
    matches = matches.filter(({ intent }) => intent !== 'booking');
  }
  return matches.length === 1 ? matches[0] : null;
};

const isValidPublicPublishedKnowledge = (entry) => {
  const id = entry?.id;
  const version = entry?.version ?? entry?.sourceVersion;
  const accessLevel = entry?.access_level ?? entry?.accessLevel;
  const expiresAt = entry?.expires_at ?? entry?.expiresAt ?? null;
  const expiry = expiresAt === null ? null : new Date(expiresAt).getTime();
  if ((typeof id !== 'string' || !id.trim()) || !Number.isSafeInteger(Number(version)) || Number(version) < 1
    || accessLevel !== 'PUBLIC' || (expiry !== null && (!Number.isFinite(expiry) || expiry <= Date.now()))) return false;
  if (entry.sourceType === 'published_faq') return entry.approved === true;
  return entry.is_active === true && entry.category_active === true
    && entry.approved_by !== null && entry.approved_by !== undefined
    && entry.approved_at !== null && entry.approved_at !== undefined;
};

const isValidPublishedKnowledgeForAccess = (entry, accessLevels) => {
  const id = entry?.id;
  const version = entry?.version ?? entry?.sourceVersion;
  const accessLevel = entry?.access_level ?? entry?.accessLevel;
  const expiresAt = entry?.expires_at ?? entry?.expiresAt ?? null;
  const expiry = expiresAt === null ? null : new Date(expiresAt).getTime();
  if (typeof id !== 'string' || !id.trim() || !Number.isSafeInteger(Number(version)) || Number(version) < 1
    || !accessLevels.includes(accessLevel) || (expiry !== null && (!Number.isFinite(expiry) || expiry <= Date.now()))) return false;
  if (entry.sourceType === 'published_faq') return entry.approved === true;
  return entry.is_active === true && entry.category_active === true
    && entry.approved_by !== null && entry.approved_by !== undefined
    && entry.approved_at !== null && entry.approved_at !== undefined;
};

const exactExternalApproval = (approval, entry) => approval?.authorized === true
  && approval.sourceId === entry.id
  && Number(approval.publishedVersion) === Number(entry.version ?? entry.sourceVersion)
  && approval.accessLevel === 'PUBLIC';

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
  provider, allowLiveInference = false, rateLimiter = null, externalKnowledgeAuthorizer = null,
  walletBalanceService = null, allowAdminLiveInference = false } = {}) => {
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

  const answerQuestionInternal = async ({ question, history = [], customerId = null, adminTest = null } = {}) => {
    const input = validateRequest({ question, history });
    const settings = await getSettings();
    const isAdminTest = adminTest !== null;
    if (!settings.enabled && !isAdminTest) throw serviceError(503, 'CHATBOT_DISABLED', 'FitPod support chat is temporarily unavailable.');
    const testState = { geminiInvoked: false, providerSucceeded: false, authorizedKnowledgeCount: 0 };
    const finish = (answer, outcome, responseSource = 'fallback', fallbackReason = null) => {
      const result = { answer, outcome };
      if (!isAdminTest) return result;
      return { ...result, testMode: adminTest.mode, simulatedAccessLevel: adminTest.accessLevel,
        responseSource, geminiInvoked: testState.geminiInvoked, providerSucceeded: testState.providerSucceeded,
        authorizedKnowledgeCount: testState.authorizedKnowledgeCount, fallbackReason };
    };
    const safeFallback = (outcome = 'fallback') => finish(settings.fallbackMessage, outcome, 'fallback', outcome);
    const authenticated = typeof customerId === 'string' && customerId.length > 0;
    const accessLevels = isAdminTest
      ? adminTest.accessLevel === 'AUTHENTICATED_CUSTOMER' ? ['PUBLIC', 'AUTHENTICATED_CUSTOMER'] : ['PUBLIC']
      : authenticated ? ['PUBLIC', 'AUTHENTICATED_CUSTOMER'] : ['PUBLIC'];
    if (classifyPersonalWalletBalance(input.question)) {
      if (isAdminTest) return finish('A real authenticated customer session is required to retrieve a personal wallet balance. Admin simulation does not access customer data.',
        'access_restricted', 'access_restriction', 'real_customer_authentication_required');
      if (!authenticated) return { answer: settings.signInGuidance, outcome: 'sign_in_required' };
      try {
        const result = await walletBalanceService?.getOwnWalletBalance(customerId);
        if (result?.currency !== 'LKR' || typeof result.balance !== 'string' || !/^\d+\.\d{2}$/.test(result.balance)) {
          throw new Error('Wallet balance response is invalid.');
        }
        const [whole, fraction] = result.balance.split('.');
        const formattedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        return { answer: `Your current FitPod Wallet balance is LKR ${formattedWhole}.${fraction}.`, outcome: 'answered' };
      } catch {
        return { answer: "I'm unable to retrieve your wallet balance right now. Please try again later or check your Wallet section.",
          outcome: 'wallet_unavailable' };
      }
    }
    if (containsPersonalWalletBalanceRequest(input.question) && !classifyPublicIntent(input.question)) {
      return isAdminTest
        ? finish('A real authenticated customer session is required to retrieve a personal wallet balance. Admin simulation does not access customer data.',
          'access_restricted', 'access_restriction', 'real_customer_authentication_required')
        : fallback(settings, 'unsupported_or_ambiguous_intent');
    }
    if (isAdminTest && PERSONALIZED_PATTERNS.some((pattern) => pattern.test(input.question))) {
      return finish('A real authenticated customer session is required for personalized requests. Admin simulation does not access customer data.',
        'access_restricted', 'access_restriction', 'real_customer_authentication_required');
    }
    if (input.sensitive) {
      return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
    }

    // Guest restriction detection is deliberately based on generic public-safe topic labels,
    // never on restricted answer text.
    const guestSimulation = isAdminTest && adminTest.accessLevel === 'GUEST';
    if ((!isAdminTest && !authenticated || guestSimulation)
      && /\b(wallet|payment|cancel(?:lation)? eligibility|my booking|my account|pod access|access code|group booking details)\b/i.test(input.question)) {
      return isAdminTest ? finish(settings.signInGuidance, 'sign_in_required', 'access_restriction', 'guest_access_restricted')
        : { answer: settings.signInGuidance, outcome: 'sign_in_required' };
    }

    const normalizedQuestion = normalizeQuestion(input.question);
    const [exactKnowledge, faqCandidates] = await Promise.all([
      knowledgeRepository.getExactMatches({ normalizedQuestion, accessLevels }),
      getFaqMatches(input.question, accessLevels),
    ]);
    const exactFaq = faqCandidates.filter((item) => normalizeQuestion(item.question) === normalizedQuestion);
    const exactMatches = [...exactKnowledge.map((item) => ({ answer: item.answer, question: item.question })),
      ...exactFaq.map((item) => ({ answer: item.answer, question: item.question }))];
    if (exactMatches.length > 20) return isAdminTest ? safeFallback('conflicting_knowledge') : fallback(settings, 'conflicting_knowledge');
    if (exactMatches.length) {
      const answers = new Set(exactMatches.map((item) => normalizeText(item.answer)));
      if (answers.size !== 1) return isAdminTest ? safeFallback('conflicting_knowledge') : fallback(settings, 'conflicting_knowledge');
      if (isSensitive(exactMatches[0].answer)) return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      if (!cleanText(exactMatches[0].answer, MAX_ANSWER)) return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      return finish(exactMatches[0].answer.trim(), 'answered', 'direct_knowledge');
    }

    const intent = classifyPublicIntent(input.question);
    if (!intent) return isAdminTest ? safeFallback('unsupported_or_ambiguous_intent') : fallback(settings, 'unsupported_or_ambiguous_intent');

    const knowledgeRows = await knowledgeRepository.searchPublished({ question: input.question, accessLevels });
    const faqRows = faqCandidates;
    const candidates = [
      ...(Array.isArray(knowledgeRows) ? knowledgeRows.map((row) => ({ ...row, score: Number(row.rank) })) : []),
      ...faqRows.map((row) => ({ ...row, sourceType: 'published_faq', version: row.sourceVersion, score: Number(row.rank) })),
    ].filter((row) => Number.isFinite(row.score) && row.score >= MIN_RELEVANCE && cleanText(row.answer, 4_000))
      .sort((a, b) => b.score - a.score || String(a.id || a.sourceReference || a.question).localeCompare(String(b.id || b.sourceReference || b.question)));
    const eligibleCandidates = isAdminTest && adminTest.mode === 'knowledge_access'
      ? candidates.filter((row) => isValidPublishedKnowledgeForAccess(row, accessLevels))
      : candidates.filter((row) => isValidPublicPublishedKnowledge(row));
    const selected = eligibleCandidates.slice(0, MAX_KNOWLEDGE_ITEMS);
    if (!selected.length) return isAdminTest ? safeFallback('insufficient_knowledge') : fallback(settings, 'insufficient_knowledge');

    if (!isAdminTest && (!allowLiveInference || !provider || typeof provider.generateAnswer !== 'function')) {
      return fallback(settings, 'provider_unavailable');
    }
    if (isAdminTest && adminTest.mode === 'live_ai' && (!allowAdminLiveInference || !provider || typeof provider.generateAnswer !== 'function')) {
      return finish(settings.fallbackMessage, 'provider_unavailable', 'fallback', 'admin_live_inference_disabled');
    }

    const authorizedKnowledge = [];
    const authorizedEntries = [];
    let hasExactAuthorization = false;
    let total = 0;
    for (const entry of selected) {
      if (isAdminTest && adminTest.mode === 'knowledge_access'
        && entry.access_level === 'AUTHENTICATED_CUSTOMER') {
        authorizedEntries.push(entry);
        continue;
      }
      if (typeof externalKnowledgeAuthorizer !== 'function') return isAdminTest
        ? safeFallback('external_knowledge_not_authorized') : fallback(settings, 'external_knowledge_not_authorized');
      let approval;
      try {
        approval = await externalKnowledgeAuthorizer({ sourceId: entry.id,
          publishedVersion: Number(entry.version ?? entry.sourceVersion), accessLevel: 'PUBLIC' });
      } catch {
        return isAdminTest ? safeFallback('external_knowledge_not_authorized')
          : fallback(settings, 'external_knowledge_not_authorized');
      }
      // A missing or explicitly negative authorization means this candidate is not
      // externally usable. An affirmative but mismatched response is unverifiable
      // state and fails closed for the entire request.
      if (approval === null || approval === undefined || approval.authorized === false) continue;
      if (approval.authorized !== true || !exactExternalApproval(approval, entry)) {
        return isAdminTest ? safeFallback('external_knowledge_not_authorized')
          : fallback(settings, 'external_knowledge_not_authorized');
      }
      hasExactAuthorization = true;
      const text = `Question: ${entry.question}\nAnswer: ${entry.answer}`;
      if (total + text.length > MAX_KNOWLEDGE_TOTAL) break;
      if (isSensitive(text)) return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      authorizedKnowledge.push(text);
      authorizedEntries.push(entry);
      total += text.length;
    }
    testState.authorizedKnowledgeCount = authorizedEntries.length;
    if (authorizedEntries.length > 1 && Math.abs(authorizedEntries[0].score - authorizedEntries[1].score) < 0.01
      && normalizeText(authorizedEntries[0].answer) !== normalizeText(authorizedEntries[1].answer)) {
      return isAdminTest ? safeFallback('conflicting_knowledge') : fallback(settings, 'conflicting_knowledge');
    }

    if (isAdminTest && adminTest.mode === 'knowledge_access') {
      const externallyEligibleCount = authorizedKnowledge.length;
      const localOnlyCount = authorizedEntries.length - externallyEligibleCount;
      if (!authorizedEntries.length) {
        return finish('Relevant knowledge is available, but its current published version is not authorized for external AI.',
          'inference_not_ready', 'inference_readiness', 'external_ai_authorization_missing');
      }
      if (!externallyEligibleCount && localOnlyCount) {
        return finish('Relevant authenticated-customer knowledge is available locally and will not be sent to Gemini.',
          'inference_not_ready', 'inference_readiness', 'authenticated_knowledge_is_not_externally_eligible');
      }
      return finish('Sufficient authorized public knowledge is available for a Live AI Test.',
        'inference_ready', 'inference_readiness');
    }

    if (!authorizedEntries.length) return isAdminTest
      ? safeFallback(hasExactAuthorization ? 'insufficient_knowledge' : 'external_knowledge_not_authorized')
      : fallback(settings, hasExactAuthorization ? 'insufficient_knowledge' : 'external_knowledge_not_authorized');

    // The external provider receives only server-owned intent text and explicitly authorized public knowledge.
    try {
      if (rateLimiter) rateLimiter.consumeProvider();
      testState.geminiInvoked = true;
      const generated = await provider.generateAnswer({ question: intent.prompt,
        priorUserMessages: [], authorizedKnowledge });
      if (!generated || typeof generated.answer !== 'string' || !cleanText(generated.answer, MAX_ANSWER)
        || /<\/?[a-z][^>]*>/i.test(generated.answer) || /\]\(https?:\/\//i.test(generated.answer)) {
        return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      }
      testState.providerSucceeded = true;
      return finish(generated.answer.trim(), 'answered', 'gemini');
    } catch (error) {
      if (isAdminTest) {
        const reason = error?.code === 'CHATBOT_RATE_LIMITED' ? 'provider_rate_limited'
          : error?.code === 'CHATBOT_TIMEOUT' ? 'provider_timeout' : 'provider_unavailable';
        return finish(settings.fallbackMessage, 'provider_unavailable', 'fallback', reason);
      }
      if (error?.code === 'CHATBOT_RATE_LIMITED') throw serviceError(429, 'CHATBOT_PROVIDER_RATE_LIMITED', 'Chat is temporarily busy. Please try again later.');
      if (error?.code === 'CHATBOT_TIMEOUT') throw serviceError(504, 'CHATBOT_PROVIDER_TIMEOUT', 'Chat did not respond in time. Please try again later.');
      throw serviceError(503, 'CHATBOT_PROVIDER_UNAVAILABLE', 'Chat is temporarily unavailable. Please try again later.');
    }
  };

  const answerQuestion = (input) => answerQuestionInternal(input);
  const answerAdminTest = ({ question, accessLevel, testMode } = {}) => {
    if (!['GUEST', 'AUTHENTICATED_CUSTOMER'].includes(accessLevel)
      || !['knowledge_access', 'live_ai'].includes(testMode)) {
      throw serviceError(400, 'CHATBOT_INVALID_INPUT', 'Admin chatbot test mode or simulated access is invalid.');
    }
    return answerQuestionInternal({ question, history: [], adminTest: { mode: testMode, accessLevel } });
  };

  return Object.freeze({ getSettings, answerQuestion, answerAdminTest });
};

module.exports = { createChatbotService, validateRequest, mapSettings, DEFAULTS, MIN_RELEVANCE,
  classifyPublicIntent, classifyPersonalWalletBalance, containsPersonalWalletBalanceRequest,
  isValidPublicPublishedKnowledge, exactExternalApproval, normalizeQuestion };
