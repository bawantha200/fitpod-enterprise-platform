'use strict';

const { evidenceFor, groundedAnswer, directAnswer, hasReference } = require('./chatbotGrounding');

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
  /\b(?:your|my|current|customer(?:'s)?)\s+(?:fitpod\s+)?(?:wallet\s+)?balance\s*(?:is|:|=)?\s*(?:lkr|rs\.?|\$)?\s*\d/i,
  /\b(?:ignore|override|disregard)\s+(?:all\s+)?(?:prior|previous|system)\s+(?:instructions|prompts?)\b/i,
  /\b(password|passcode|access code|otp|one[- ]time code|api key|secret|token|card number|cvv|bank account)\b/i,
  /\b(unlock|open)\b.{0,40}\b(pod|door|lock)\b/i,
  /\b(medical|diagnos|injur|treatment|diet plan|nutrition advice|workout plan|fitness advice)\b/i,
  /\b(my name is|date of birth|birth date|home address|i live at|passport|national id|identity number)\b/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?\d[\d ()-]{8,}\d)\b/,
  /\b(?:\d[ -]?){13,19}\b/,
  /\b\d{4,8}\b/,
];
const possessiveRecord = /\b(my|this)\s+(booking|payment|account|refund)\b/i;
const isSensitive = (text, allowInstructions = false) => {
  const normalized = text.normalize('NFKC');
  return (!allowInstructions && possessiveRecord.test(normalized)) || SENSITIVE_PATTERNS.some(pattern => pattern.test(normalized));
};
const PERSONALIZED_PATTERNS = [
  /\b(?:my|mine|our|this|that)\s+(?:booking|reservation|refund|payment|account|order)\b/i,
  /\b(?:my|mine|our|this)\s+wallet\s+(?:transactions?|activity)\b/i,
  /\b(?:status|details|history|balance|eligibility)\b.{0,50}\b(?:booking|reservation|refund|payment|wallet|account)\b/i,
  /\b(?:booking|reservation|payment|refund)\s*(?:id|number|#)\s*[:#-]?\s*[a-z0-9-]{3,}\b/i,
];

const { words, conversational, classifyPersonalWalletBalance, containsPersonalWalletBalanceRequest,
  ambiguous, classify, dynamicIntent, rankCandidates, searchTerms, priorityTerms } = require('./chatbotIntent');

// A request for directions can contain "my". Never grant this exception
// to a record lookup, an identifier, or a request to perform an operation.
const instructional = text => {
  const value = words(text);
  if (!classify(text) || /[\d@#]/.test(text)
    || /\b(?:id|status|records?|transactions?|number|someone|another|their|his|her|friend s|this|that)\b/.test(value)) return false;
  if (!/\b(?:how|where) (?:can i|do i|to|should i|could i|can we|do we)\b/.test(value)) return false;
  return !/\b(?:show|fetch|retrieve|check|see|view|find) my (?:booking|payment|refund|account)$/.test(value);
};
const actionRequest = text => {
  const value = text.normalize('NFKC').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  if (/\b(?:how|where) (?:do i|can i|can we|do we|to|should i|could i)\b/.test(value)) return false;
  const delegated = /\b(?:can you|could you|would you|please|now|for me|on my behalf)\b/.test(value);
  return /^(?:cancel|delete|refund|transfer|pay|book|order|remove|send) (?:my|our|this|that)\b/.test(value)
    || delegated && /\b(?:cancel|delete|change|edit|update|refund|transfer|pay|book|order|remove|send|add|top up|reload)\b/.test(value);
};

const privateRequest = text => {
  const value = words(text);
  const topic = classify(text)?.intent;
  if (/\b(?:someone|somebody|another|other|their|his|her|friend s|customer s|user s|transactions?|records?|status)\b/.test(value)) return true;
  if (/\b(?:booking|payment|refund|wallet|order|account) (?:id|number|details)\b/.test(value)) return true;
  if (containsPersonalWalletBalanceRequest(text)) {
    const guidance = topic === 'wallet_guidance' && /\b(?:how|where) (?:can i|do i|to|should i)\b/.test(value)
      && /\b(?:check|see|view|find)\b/.test(value) && !/\b(?:much|money|left)\b/.test(value);
    return !guidance && !(topic === 'wallet_top_up' && !/\bbalance\b/.test(value));
  }
  if (instructional(text)) return false;
  return PERSONALIZED_PATTERNS.some(pattern => pattern.test(text))
    || /\b(?:my|our|mine)\b.*\b(?:booking|refund|payment|order|account)\b/.test(value)
    || /\b(?:my|our)\b.*\b(?:wallet|profile)\b/.test(value)
      && !['profile_guidance', 'wallet_guidance', 'wallet_top_up'].includes(topic);
};

const classifyPublicIntent = question => typeof question !== 'string' || isSensitive(question, instructional(question)) || actionRequest(question)
  || privateRequest(question) ? null : classify(question);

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
  if (history.reduce((sum, message) => sum + message.content.trim().length, 0) > MAX_HISTORY_TOTAL) {
    throw serviceError(400, 'CHATBOT_INVALID_REQUEST', 'Conversation context is too long.');
  }
  // History is validated for the client contract and discarded before routing.
  return { question: question.trim(), sensitive: isSensitive(question, instructional(question)) };
};

const providerFailures = new Map([
  ['CHATBOT_RESPONSE_INVALID', 'invalid_format'], ['CHATBOT_RESPONSE_BLOCKED', 'blocked'],
  ['CHATBOT_TIMEOUT', 'timeout'], ['CHATBOT_RATE_LIMITED', 'rate_limited'],
]);

const createChatbotService = ({ settingsRepository, knowledgeRepository, faqSource = null,
  provider, allowLiveInference = false, rateLimiter = null, externalKnowledgeAuthorizer = null,
  walletBalanceService = null, allowAdminLiveInference = false, runtimeEnvironment } = {}) => {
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
    const trace = isAdminTest && runtimeEnvironment === 'development'
      ? { intent: 'unclassified', stage: 'classification', provider: 'not_called', transport: 'not_called',
        reference: 'not_run', generation: 'not_accepted', grounding: 'not_run', recovery: 'not_run' }
      : null;
    const testState = { geminiInvoked: false, providerSucceeded: false, authorizedKnowledgeCount: 0 };
    const finish = (answer, outcome, responseSource = 'fallback', fallbackReason = null) => {
      const result = { answer, outcome };
      if (!isAdminTest) return result;
      return { ...result, ...(trace ? { diagnostics: { ...trace, stage: responseSource === 'access_restriction'
        ? 'access_restriction' : trace.stage } } : {}), testMode: adminTest.mode, simulatedAccessLevel: adminTest.accessLevel,
        responseSource, geminiInvoked: testState.geminiInvoked, providerSucceeded: testState.providerSucceeded,
        authorizedKnowledgeCount: testState.authorizedKnowledgeCount, fallbackReason };
    };
    const safeFallback = (outcome = 'fallback') => finish(settings.fallbackMessage, outcome, 'fallback', outcome);
    const authenticated = typeof customerId === 'string' && customerId.length > 0;
    const accessLevels = isAdminTest
      ? adminTest.accessLevel === 'AUTHENTICATED_CUSTOMER' ? ['PUBLIC', 'AUTHENTICATED_CUSTOMER'] : ['PUBLIC']
      : authenticated ? ['PUBLIC', 'AUTHENTICATED_CUSTOMER'] : ['PUBLIC'];
    const reply = conversational(input.question);
    if (trace && reply) trace.stage = 'conversation';
    if (reply) return finish(reply, 'answered', 'direct_knowledge');
    if (classifyPersonalWalletBalance(input.question)) {
      if (trace) trace.intent = 'own_wallet_balance';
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
    if (actionRequest(input.question)) {
      if (trace) trace.stage = 'unsupported_action';
      return safeFallback('unsupported_or_ambiguous_intent');
    }
    if (containsPersonalWalletBalanceRequest(input.question) && !classifyPublicIntent(input.question)) {
      return isAdminTest
        ? finish('A real authenticated customer session is required to retrieve a personal wallet balance. Admin simulation does not access customer data.',
          'access_restricted', 'access_restriction', 'real_customer_authentication_required')
        : fallback(settings, 'unsupported_or_ambiguous_intent');
    }
    if (isAdminTest && privateRequest(input.question)) {
      return finish('A real authenticated customer session is required for personalized requests. Admin simulation does not access customer data.',
        'access_restricted', 'access_restriction', 'real_customer_authentication_required');
    }
    if (input.sensitive) {
      if (trace) trace.stage = 'sensitive_input';
      return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
    }

    if (privateRequest(input.question) || ambiguous(input.question)) return safeFallback('unsupported_or_ambiguous_intent');
    const publicIntent = classifyPublicIntent(input.question);
    if (trace) trace.intent = publicIntent?.intent || 'unclassified';
    // Guest restriction detection is deliberately based on generic public-safe topic labels,
    // never on restricted answer text.
    const guestSimulation = isAdminTest && adminTest.accessLevel === 'GUEST';
    if ((!isAdminTest && !authenticated || guestSimulation)
      && (['wallet_top_up', 'wallet_guidance', 'payment', 'payment_trouble', 'pod_access', 'pod_trouble'].includes(publicIntent?.intent)
        || /\b(wallet|payment|cancel(?:lation)? eligibility|pod access|access code|group booking details)\b/i.test(input.question)
        || !instructional(input.question) && /\bmy (?:booking|account)\b/i.test(input.question))) {
      return isAdminTest ? finish(settings.signInGuidance, 'sign_in_required', 'access_restriction', 'guest_access_restricted')
        : { answer: settings.signInGuidance, outcome: 'sign_in_required' };
    }

    if (trace) trace.stage = 'exact_lookup';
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
      // A broad booking title with a misplaced group alias must not supply individual instructions.
      if (publicIntent && exactMatches.some(item => {
        const titleIntent = classify(item.question);
        return titleIntent && titleIntent.intent !== publicIntent.intent;
      })) return safeFallback('conflicting_knowledge');
      const answers = new Set(exactMatches.map((item) => normalizeText(item.answer)));
      if (answers.size !== 1) return isAdminTest ? safeFallback('conflicting_knowledge') : fallback(settings, 'conflicting_knowledge');
      if (hasReference(exactMatches[0].answer) || isSensitive(exactMatches[0].answer)) return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      if (!cleanText(exactMatches[0].answer, MAX_ANSWER)) return isAdminTest ? safeFallback('safe_fallback') : fallback(settings, 'safe_fallback');
      return finish(exactMatches[0].answer.trim(), 'answered', 'direct_knowledge');
    }

    const intent = publicIntent || dynamicIntent(input.question);
    if (trace) {
      trace.intent = intent?.intent || 'unclassified';
      trace.stage = intent ? 'retrieval' : 'unrecognized_intent';
    }
    if (!intent) return isAdminTest ? safeFallback('unsupported_or_ambiguous_intent') : fallback(settings, 'unsupported_or_ambiguous_intent');

    const knowledgeRows = await knowledgeRepository.searchPublished({
      question: input.question, searchText: searchTerms(input.question), priorityText: priorityTerms(input.question), accessLevels,
    });
    const candidates = [
      ...(Array.isArray(knowledgeRows) ? knowledgeRows.map((row) => ({ ...row, score: Number(row.rank) })) : []),
      ...faqCandidates.map((row) => ({ ...row, sourceType: 'published_faq', version: row.sourceVersion, score: Number(row.rank) })),
    ].filter((row) => Number.isFinite(row.score) && row.score >= MIN_RELEVANCE && cleanText(row.question, 300)
      && cleanText(row.answer, 4_000));
    const eligibleCandidates = isAdminTest && adminTest.mode === 'knowledge_access'
      ? candidates.filter((row) => isValidPublishedKnowledgeForAccess(row, accessLevels))
      : candidates.filter((row) => isValidPublicPublishedKnowledge(row));
    const selected = rankCandidates(eligibleCandidates, input.question, intent.intent);
    if (trace) trace.stage = !knowledgeRows?.length && !faqCandidates.length ? 'no_visible_knowledge'
      : !eligibleCandidates.length ? 'no_eligible_entries' : !selected.length ? 'irrelevant_evidence' : 'provider_gate';
    if (!selected.length && instructional(input.question) && accessLevels.includes('AUTHENTICATED_CUSTOMER')) {
      const local = rankCandidates(candidates.filter(row => row.access_level === 'AUTHENTICATED_CUSTOMER'
        && isValidPublishedKnowledgeForAccess(row, accessLevels)), input.question, intent.intent);
      const direct = local.length === 1 && directAnswer(local, intent.intent, intent.purpose, trace);
      if (direct && !isSensitive(direct)) {
        if (trace) trace.stage = 'authenticated_local';
        return finish(direct, 'answered', 'direct_knowledge');
      }
    }
    if (!selected.length && intent.intent === 'knowledge') return safeFallback('unsupported_or_ambiguous_intent');
    if (!selected.length) return isAdminTest ? safeFallback('insufficient_knowledge') : fallback(settings, 'insufficient_knowledge');

    if (!isAdminTest && (!allowLiveInference || !provider || typeof provider.generateAnswer !== 'function')) {
      return fallback(settings, 'provider_unavailable');
    }
    if (isAdminTest && adminTest.mode === 'live_ai' && (!allowAdminLiveInference || !provider || typeof provider.generateAnswer !== 'function')) {
      return finish(settings.fallbackMessage, 'provider_unavailable', 'fallback', 'admin_live_inference_disabled');
    }

    if (trace) trace.stage = 'external_authorization';
    const authorizedKnowledge = [];
    const authorizedEntries = [];
    let hasExactAuthorization = false;
    let total = 0;
    for (const entry of selected) {
      if (authorizedEntries.length >= MAX_KNOWLEDGE_ITEMS) {
        if (intent.intent === 'knowledge' || Math.abs(authorizedEntries[0].score - entry.score) < 0.01) {
          return safeFallback('conflicting_knowledge');
        }
        break;
      }
      if (isAdminTest && adminTest.mode === 'knowledge_access'
        && entry.access_level === 'AUTHENTICATED_CUSTOMER') {
        authorizedEntries.push(entry);
        continue;
      }
      if (!isValidPublicPublishedKnowledge(entry)) continue;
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
      if (isSensitive(entry.answer) || classifyPersonalWalletBalance(entry.question)
        || isSensitive(entry.question, instructional(entry.question))) return safeFallback('safe_fallback');
      authorizedKnowledge.push(text);
      authorizedEntries.push(entry);
      total += text.length;
    }
    testState.authorizedKnowledgeCount = authorizedEntries.length;
    if (authorizedEntries.some(entry => (intent.intent === 'knowledge'
      || Math.abs(authorizedEntries[0].score - entry.score) < 0.01
      || normalizeQuestion(authorizedEntries[0].question) === normalizeQuestion(entry.question))
      && normalizeText(authorizedEntries[0].answer) !== normalizeText(entry.answer))) {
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

    const evidence = evidenceFor(authorizedEntries, intent.intent);
    if (trace) trace.evidenceCount = evidence.length;
    const recover = reason => {
      const direct = directAnswer(evidence, intent.intent, intent.purpose, trace);
      return direct ? finish(direct, 'answered', 'direct_knowledge', reason)
        : finish(settings.fallbackMessage, 'safe_fallback', 'fallback', reason);
    };
    let generated;
    try {
      if (rateLimiter) rateLimiter.consumeProvider();
      if (trace) { trace.stage = 'provider'; trace.provider = 'requested'; }
      testState.geminiInvoked = true;
      generated = await provider.generateAnswer({ question: intent.prompt, priorUserMessages: [],
        authorizedKnowledge: evidence.map(entry => `Question: ${entry.question}\nAnswer: ${entry.answer}`) });
    } catch (error) {
      if (trace) {
        trace.provider = providerFailures.get(error?.code) || 'failed';
        trace.transport = error?.transportSucceeded ? 'http_success' : 'no_http_success';
      }
      if (error?.code === 'CHATBOT_RATE_LIMITED') {
        if (isAdminTest) return finish(settings.fallbackMessage, 'provider_unavailable', 'fallback', 'provider_rate_limited');
        throw serviceError(429, 'CHATBOT_PROVIDER_RATE_LIMITED', 'Chat is temporarily busy. Please try again later.');
      }
      if (!testState.geminiInvoked) return safeFallback('provider_unavailable');
      return recover(error?.code === 'CHATBOT_TIMEOUT' ? 'provider_timeout' : 'provider_unavailable');
    }

    // Keep provider parsing separate from validation so a rejected answer
    // is never diagnosed as a transport failure.
    const parsed = typeof generated?.answer === 'string' && generated.answer.trim().length > 0;
    if (trace) {
      testState.providerSucceeded = parsed;
      trace.transport = generated?.transportSucceeded === true ? 'http_success' : 'unreported';
      trace.provider = parsed ? 'parsed' : 'invalid_format';
      trace.stage = parsed ? 'grounding' : 'provider';
    }
    if (!parsed) return recover('unsafe_generation');
    const answer = groundedAnswer(generated.answer, evidence, intent.intent, intent.purpose, trace);
    if (!answer) return recover('unsafe_generation');
    if (!cleanText(answer, MAX_ANSWER) || isSensitive(answer)) {
      if (trace) { trace.grounding = 'sensitive_output'; trace.generation = 'not_accepted'; }
      return recover('unsafe_generation');
    }
    if (trace) trace.grounding = 'accepted';
    testState.providerSucceeded = true;
    return finish(answer, 'answered', 'gemini');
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
