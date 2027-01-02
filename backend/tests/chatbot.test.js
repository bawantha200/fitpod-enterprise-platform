'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createChatbotService, DEFAULTS, normalizeQuestion, classifyPublicIntent,
  classifyPersonalWalletBalance } = require('../src/modules/chatbot/services/chatbotService');
const { createChatbotRateLimiter } = require('../src/modules/chatbot/services/chatbotRateLimiter');
const { createChatbotKnowledgeRepository } = require('../src/modules/chatbot/repositories/chatbotKnowledgeRepository');
const { createChatbotSettingsRepository } = require('../src/modules/chatbot/repositories/chatbotSettingsRepository');
const { createPublishedFaqSource } = require('../src/modules/chatbot/repositories/publishedFaqSource');
const { createChatbotAgeConfirmationService, SESSION_TTL_MS } = require('../src/modules/chatbot/services/chatbotAgeConfirmationService');
const { createChatbotRouter, publicSettings } = require('../src/modules/chatbot/routes/chatbotRoutes');

const enabledSettings = Object.freeze({ ...DEFAULTS, enabled: true });
const createHarness = ({ settings = enabledSettings, exact = [], search = [], faqSource = null,
  provider = { generateAnswer: async () => ({ answer: 'Grounded answer.' }) }, allowLiveInference = true,
  allowAdminLiveInference = false, externalKnowledgeAuthorizer = null, walletBalanceService = null, limiter = null } = {}) => {
  const settingsRepository = { getPublicSettings: async () => settings && ({
    enabled: settings.enabled, welcome_message: settings.welcomeMessage,
    suggested_questions: settings.suggestedQuestions, fallback_message: settings.fallbackMessage,
    sign_in_guidance: settings.signInGuidance, support_contact: settings.supportContact,
  }) };
  const knowledgeRepository = {
    getExactMatches: async ({ accessLevels }) => exact.filter((row) => accessLevels.includes(row.access_level || row.accessLevel)),
    searchPublished: async ({ accessLevels }) => search.filter((row) => accessLevels.includes(row.access_level || row.accessLevel)),
  };
  return { service: createChatbotService({ settingsRepository, knowledgeRepository, faqSource, provider,
    allowLiveInference, allowAdminLiveInference, externalKnowledgeAuthorizer, walletBalanceService, rateLimiter: limiter }), knowledgeRepository };
};

test('missing settings produce disabled public-safe defaults', async () => {
  const harness = createHarness({ settings: null });
  assert.deepEqual(await harness.service.getSettings(), DEFAULTS);
  await assert.rejects(harness.service.answerQuestion({ question: 'Hello' }), (error) => error.code === 'CHATBOT_DISABLED');
});

test('public settings expose validated branding and retain defaults for older rows', () => {
  assert.deepEqual([publicSettings(DEFAULTS).displayName, publicSettings(DEFAULTS).launcherText, publicSettings(DEFAULTS).subtitle],
    ['FitPod Assistant', 'Ask FitPod', 'Your Virtual Assistant']);
  assert.deepEqual([publicSettings({ enabled: false }).displayName, publicSettings({ enabled: false }).launcherText, publicSettings({ enabled: false }).subtitle],
    ['FitPod Assistant', 'Ask FitPod', 'Your Virtual Assistant']);
});

test('disabled chatbot never invokes Gemini or retrieval', async () => {
  let retrievals = 0;
  let calls = 0;
  const harness = createHarness({ settings: { ...enabledSettings, enabled: false },
    provider: { generateAnswer: async () => { calls += 1; } } });
  harness.knowledgeRepository.getExactMatches = async () => { retrievals += 1; return []; };
  await assert.rejects(harness.service.answerQuestion({ question: 'Question?' }), (error) => error.code === 'CHATBOT_DISABLED');
  assert.equal(retrievals, 0);
  assert.equal(calls, 0);
});

test('guest retrieval is filtered to PUBLIC before direct exact response', async () => {
  let received;
  const row = { question: 'What is FitPod?', answer: 'A private gym pod service.', access_level: 'PUBLIC' };
  const harness = createHarness({ exact: [row] });
  harness.knowledgeRepository.getExactMatches = async (args) => { received = args; return [row]; };
  const result = await harness.service.answerQuestion({ question: ' What is FitPod? ' });
  assert.deepEqual(received.accessLevels, ['PUBLIC']);
  assert.deepEqual(result, { answer: row.answer, outcome: 'answered' });
});

test('exact question normalization handles case, whitespace, and harmless terminal punctuation without stripping meaningful punctuation', () => {
  const variations = ['What is FitPod?', 'What is FitPod', 'what is fitpod?', 'WHAT IS FITPOD?', 'What  is  FitPod?'];
  assert.deepEqual(variations.map(normalizeQuestion), Array(5).fill('what is fitpod'));
  assert.equal(normalizeQuestion('  Is FitPod open: today?  '), 'is fitpod open: today');
  assert.equal(normalizeQuestion('Is FitPod open; today?'), 'is fitpod open; today');
});

test('normalized exact questions return directly and normalization collisions with different answers fail closed', async () => {
  let providerCalls = 0;
  const row = { question: 'What is FitPod?', answer: 'FitPod is a fitness facility.', access_level: 'PUBLIC' };
  const harness = createHarness({ allowLiveInference: true,
    provider: { generateAnswer: async () => { providerCalls += 1; return { answer: 'Unexpected.' }; } } });
  harness.knowledgeRepository.getExactMatches = async ({ normalizedQuestion }) => normalizedQuestion === 'what is fitpod' ? [row] : [];
  for (const question of ['What is FitPod?', 'What is FitPod', 'what is fitpod?', 'WHAT IS FITPOD?', 'What  is  FitPod?']) {
    assert.deepEqual(await harness.service.answerQuestion({ question }), { answer: row.answer, outcome: 'answered' });
  }
  assert.equal(providerCalls, 0);

  harness.knowledgeRepository.getExactMatches = async ({ normalizedQuestion }) => normalizedQuestion === 'what is fitpod'
    ? [row, { question: 'What is FitPod!!!', answer: 'A different approved description.', access_level: 'PUBLIC' }] : [];
  assert.equal((await harness.service.answerQuestion({ question: ' What   is FitPod?! ' })).outcome, 'conflicting_knowledge');
  assert.equal(providerCalls, 0);
});

test('supported natural FitPod question variations retrieve authorized evidence using a fixed provider prompt', async () => {
  const providerInputs = [];
  const searchedQuestions = [];
  const row = { id: 'synthetic-fitpod-v1', version: 1, question: 'What is FitPod?', answer: 'FitPod is a fitness facility.',
    rank: 0.2, access_level: 'PUBLIC', is_active: true, category_active: true,
    approved_by: 'synthetic-admin', approved_at: '2026-12-01T00:00:00.000Z' };
  const harness = createHarness({ provider: { generateAnswer: async (input) => {
    providerInputs.push(input); return { answer: 'FitPod is a fitness facility.' };
  } }, externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }) });
  harness.knowledgeRepository.getExactMatches = async () => [];
  harness.knowledgeRepository.searchPublished = async ({ question }) => { searchedQuestions.push(question); return [row]; };
  for (const question of ['Can you explain FitPod?', 'Tell me about FitPod', 'What does FitPod offer?']) {
    const result = await harness.service.answerQuestion({ question, history: [{ role: 'user', content: 'Earlier synthetic message.' }] });
    assert.deepEqual(result, { answer: 'FitPod is a fitness facility.', outcome: 'answered' });
  }
  assert.deepEqual(searchedQuestions, ['Can you explain FitPod?', 'Tell me about FitPod', 'What does FitPod offer?']);
  assert.equal(providerInputs.length, 3);
  for (const input of providerInputs) {
    assert.equal(input.question, 'Answer the general FitPod information question using only the approved public knowledge supplied.');
    assert.deepEqual(input.priorUserMessages, []);
    assert.deepEqual(input.authorizedKnowledge, ['Question: What is FitPod?\nAnswer: FitPod is a fitness facility.']);
    assert.equal(JSON.stringify(input).includes('Can you explain FitPod?'), false);
    assert.equal(JSON.stringify(input).includes('Earlier synthetic message.'), false);
  }
});

test('mixed external authorizations send only exact-version authorized public candidates to Gemini', async () => {
  const providerInputs = [];
  const rows = [
    { id: 'authorized-v2', version: 2, question: 'FitPod overview', answer: 'Approved public overview.', rank: 0.3,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
    { id: 'not-authorized', version: 1, question: 'Extra details', answer: 'Must not reach Gemini.', rank: 0.2,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
    { id: 'stale-v3', version: 3, question: 'Old authorization', answer: 'Stale content must not reach Gemini.', rank: 0.1,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
  ];
  let retrievedAccessLevels;
  const harness = createHarness({ provider: { generateAnswer: async (input) => {
    providerInputs.push(input); return { answer: 'Approved public overview.' };
  } }, externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => {
    if (sourceId === 'not-authorized' || sourceId === 'stale-v3') return null;
    return { authorized: true, sourceId, publishedVersion, accessLevel };
  } });
  harness.knowledgeRepository.searchPublished = async ({ accessLevels }) => {
    retrievedAccessLevels = accessLevels; return rows.filter((row) => accessLevels.includes(row.access_level));
  };
  const result = await harness.service.answerQuestion({ question: 'Can you explain FitPod?',
    history: [{ role: 'user', content: 'Do not send this context.' }] });
  assert.equal(result.outcome, 'answered');
  assert.deepEqual(retrievedAccessLevels, ['PUBLIC']);
  assert.equal(providerInputs.length, 1);
  assert.deepEqual(providerInputs[0].authorizedKnowledge,
    ['Question: FitPod overview\nAnswer: Approved public overview.']);
  assert.deepEqual(providerInputs[0].priorUserMessages, []);
  assert.equal(JSON.stringify(providerInputs[0]).includes('Must not reach Gemini'), false);
  assert.equal(JSON.stringify(providerInputs[0]).includes('Stale content'), false);
});

test('no authorized external knowledge returns safe fallback without invoking provider', async () => {
  let calls = 0;
  const row = { id: 'public-v1', version: 1, question: 'FitPod overview', answer: 'Approved public overview.', rank: 0.2,
    access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' };
  const harness = createHarness({ search: [row], provider: { generateAnswer: async () => { calls += 1; return { answer: 'No.' }; } },
    externalKnowledgeAuthorizer: async () => null });
  const result = await harness.service.answerQuestion({ question: 'Can you explain FitPod?' });
  assert.equal(result.outcome, 'external_knowledge_not_authorized');
  assert.equal(result.answer, enabledSettings.fallbackMessage);
  assert.equal(calls, 0);
});

test('authorized content is rechecked for conflicts and authorization errors fail closed', async () => {
  let calls = 0;
  const rows = [
    { id: 'approved-a', version: 1, question: 'Overview A', answer: 'Public answer A.', rank: 0.30,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
    { id: 'unapproved-b', version: 1, question: 'Overview B', answer: 'Conflicting answer B.', rank: 0.305,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
  ];
  const provider = { generateAnswer: async () => { calls += 1; return { answer: 'Public answer A.' }; } };
  const oneAuthorized = createHarness({ search: rows, provider,
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => sourceId === 'approved-a'
      ? { authorized: true, sourceId, publishedVersion, accessLevel } : null });
  assert.equal((await oneAuthorized.service.answerQuestion({ question: 'Can you explain FitPod?' })).outcome, 'answered');
  assert.equal(calls, 1);

  const conflicting = createHarness({ search: rows, provider,
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) =>
      ({ authorized: true, sourceId, publishedVersion, accessLevel }) });
  assert.equal((await conflicting.service.answerQuestion({ question: 'Can you explain FitPod?' })).outcome, 'conflicting_knowledge');
  assert.equal(calls, 1);

  const failedLookup = createHarness({ search: [rows[0]], provider,
    externalKnowledgeAuthorizer: async () => { throw new Error('synthetic lookup failure'); } });
  assert.equal((await failedLookup.service.answerQuestion({ question: 'Can you explain FitPod?' })).outcome,
    'external_knowledge_not_authorized');
  assert.equal(calls, 1);
});

test('Admin Knowledge and Access Test simulates customer knowledge locally without Gemini or customer identity', async () => {
  let providerCalls = 0;
  let walletCalls = 0;
  let accessLevels;
  const privateRow = { id: 'private-guide-v1', version: 1, question: 'Booking instructions',
    answer: 'Use the customer booking page.', rank: 0.2, access_level: 'AUTHENTICATED_CUSTOMER',
    is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' };
  const harness = createHarness({ search: [privateRow], allowAdminLiveInference: true,
    walletBalanceService: { getOwnWalletBalance: async () => { walletCalls += 1; return { balance: '1.00', currency: 'LKR' }; } },
    provider: { generateAnswer: async () => { providerCalls += 1; return { answer: 'Unexpected.' }; } },
    externalKnowledgeAuthorizer: async () => null });
  harness.knowledgeRepository.searchPublished = async ({ accessLevels: value }) => {
    accessLevels = value; return privateRow.access_level && value.includes(privateRow.access_level) ? [privateRow] : [];
  };
  const guest = await harness.service.answerAdminTest({ question: 'How do I book?', accessLevel: 'GUEST', testMode: 'knowledge_access' });
  assert.equal(guest.outcome, 'insufficient_knowledge');
  assert.equal(guest.responseSource, 'fallback');
  const customer = await harness.service.answerAdminTest({ question: 'How do I book?',
    accessLevel: 'AUTHENTICATED_CUSTOMER', testMode: 'knowledge_access' });
  assert.deepEqual(accessLevels, ['PUBLIC', 'AUTHENTICATED_CUSTOMER']);
  assert.equal(customer.outcome, 'inference_not_ready');
  assert.equal(customer.responseSource, 'inference_readiness');
  assert.equal(customer.authorizedKnowledgeCount, 1);
  assert.equal(customer.geminiInvoked, false);
  const wallet = await harness.service.answerAdminTest({ question: 'What is my wallet balance?',
    accessLevel: 'AUTHENTICATED_CUSTOMER', testMode: 'live_ai' });
  assert.equal(wallet.responseSource, 'access_restriction');
  assert.equal(wallet.geminiInvoked, false);
  assert.equal(walletCalls, 0);
  assert.equal(providerCalls, 0);
});

test('Admin Live AI Test uses only current authorized public knowledge and reports actual provider execution', async () => {
  const calls = [];
  const row = { id: 'public-live-v3', version: 3, question: 'FitPod overview', answer: 'Public approved facts.', rank: 0.3,
    access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' };
  const harness = createHarness({ search: [row], allowAdminLiveInference: true,
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => ({
      authorized: true, sourceId, publishedVersion, accessLevel,
    }), provider: { generateAnswer: async (payload) => { calls.push(payload); return { answer: 'Public approved facts.' }; } } });
  const result = await harness.service.answerAdminTest({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'live_ai' });
  assert.deepEqual(result, { answer: 'Public approved facts.', outcome: 'answered', testMode: 'live_ai',
    simulatedAccessLevel: 'GUEST', responseSource: 'gemini', geminiInvoked: true, providerSucceeded: true,
    authorizedKnowledgeCount: 1, fallbackReason: null });
  assert.deepEqual(calls[0].priorUserMessages, []);
  assert.equal(calls[0].question.includes('Can you explain FitPod?'), false);
  assert.deepEqual(calls[0].authorizedKnowledge, ['Question: FitPod overview\nAnswer: Public approved facts.']);

  const exact = createHarness({ exact: [{ question: 'What is FitPod?', answer: 'Direct approved answer.', access_level: 'PUBLIC' }],
    allowAdminLiveInference: true, provider: { generateAnswer: async () => { throw new Error('exact must bypass provider'); } } });
  const direct = await exact.service.answerAdminTest({ question: 'What is FitPod?', accessLevel: 'GUEST', testMode: 'live_ai' });
  assert.equal(direct.responseSource, 'direct_knowledge');
  assert.equal(direct.geminiInvoked, false);

  const disabled = createHarness({ search: [row], allowAdminLiveInference: false,
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => ({ authorized: true, sourceId, publishedVersion, accessLevel }),
    provider: { generateAnswer: async () => { throw new Error('must not invoke'); } } });
  const blocked = await disabled.service.answerAdminTest({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'live_ai' });
  assert.equal(blocked.geminiInvoked, false);
  assert.equal(blocked.fallbackReason, 'admin_live_inference_disabled');

  const failing = createHarness({ search: [row], allowAdminLiveInference: true,
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => ({ authorized: true, sourceId, publishedVersion, accessLevel }),
    provider: { generateAnswer: async () => { throw Object.assign(new Error('private provider details'), { code: 'CHATBOT_TIMEOUT' }); } } });
  const failed = await failing.service.answerAdminTest({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'live_ai' });
  assert.equal(failed.geminiInvoked, true);
  assert.equal(failed.providerSucceeded, false);
  assert.equal(failed.fallbackReason, 'provider_timeout');
  assert.equal(failed.answer.includes('private provider details'), false);
});

test('customer assistance question variations classify to one fixed public intent', () => {
  const cases = [
    ['How do I book a pod?', 'booking'],
    ['Show me the booking steps.', 'booking'],
    ['Where can I see my old bookings?', 'booking_history_guidance'],
    ['How do I add money to my wallet?', 'wallet_top_up'],
    ['How can I change my profile?', 'profile_guidance'],
    ['Where is FitPod located?', 'business_location_contact'],
    ['What is the FitPod contact number?', 'business_location_contact'],
    ['How do I order food from the Cafe?', 'cafe_order'],
    ['How can I add a friend?', 'friends'],
  ];
  for (const [question, expected] of cases) assert.equal(classifyPublicIntent(question)?.intent, expected, question);
  assert.equal(classifyPublicIntent('What is my wallet balance?'), null);
});

test('assistance topics use only fixed prompt and authorized evidence, never raw customer input or history', async () => {
  const cases = [
    ['How do I add money to my wallet?', 'wallet_top_up'],
    ['How can I change my profile?', 'profile_guidance'],
    ['Where is FitPod located?', 'business_location_contact'],
    ['How do I order food from the Cafe?', 'cafe_order'],
    ['How can I add a friend?', 'friends'],
    ['Where can I see my old bookings?', 'booking_history_guidance'],
  ];
  for (const [question, intent] of cases) {
    let providerInput;
    const row = { id: `synthetic-${intent}`, version: 1, question: 'Approved synthetic guidance', aliases: [question],
      answer: 'Synthetic approved public guidance.', rank: 0.3, access_level: 'PUBLIC', is_active: true,
      category_active: true, approved_by: 'synthetic-admin', approved_at: '2026-12-01T00:00:00Z' };
    const harness = createHarness({ provider: { generateAnswer: async (input) => {
      providerInput = input; return { answer: 'Synthetic approved public guidance.' };
    } }, externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }) });
    harness.knowledgeRepository.getExactMatches = async () => [];
    harness.knowledgeRepository.searchPublished = async () => [row];
    const result = await harness.service.answerQuestion({ question, customerId: 'verified-customer',
      history: [{ role: 'user', content: 'Private prior context.' }] });
    assert.deepEqual(result, { answer: 'Synthetic approved public guidance.', outcome: 'answered' });
    assert.equal(providerInput.question, classifyPublicIntent(question).prompt);
    assert.deepEqual(providerInput.priorUserMessages, []);
    assert.deepEqual(providerInput.authorizedKnowledge, ['Question: Approved synthetic guidance\nAnswer: Synthetic approved public guidance.']);
    assert.equal(JSON.stringify(providerInput).includes(question), false);
    assert.equal(JSON.stringify(providerInput).includes('Private prior context.'), false);
  }
});

test('personal wallet balance stays out of retrieval and Gemini while general top-up guidance remains supported', async () => {
  let providerCalls = 0;
  let retrievalCalls = 0;
  const harness = createHarness({ provider: { generateAnswer: async () => {
    providerCalls += 1; return { answer: 'Unexpected.' };
  } } });
  harness.knowledgeRepository.getExactMatches = async () => { retrievalCalls += 1; return []; };
  const result = await harness.service.answerQuestion({ question: 'What is my wallet balance?', customerId: 'verified-customer' });
  assert.equal(result.outcome, 'wallet_unavailable');
  assert.equal(retrievalCalls, 0);
  assert.equal(providerCalls, 0);
  assert.equal(classifyPublicIntent('How do I add money to my wallet?')?.intent, 'wallet_top_up');
});

test('personal wallet balance questions are deterministic, precision-safe, and bypass retrieval and Gemini', async () => {
  const questions = [
    'What is my wallet balance?', 'What is my current wallet balance?', 'Show my wallet balance.',
    'Check my wallet balance?', 'How much money is in my wallet?', 'How much is in my FitPod wallet?',
    'What is my current balance?',
  ];
  let walletCalls = 0;
  let retrievalCalls = 0;
  let providerCalls = 0;
  const harness = createHarness({ allowLiveInference: true,
    walletBalanceService: { getOwnWalletBalance: async (customerId) => {
      walletCalls += 1;
      assert.equal(customerId, 'verified-customer');
      return { balance: '2500.05', currency: 'LKR' };
    } }, provider: { generateAnswer: async () => { providerCalls += 1; return { answer: 'Unexpected.' }; } } });
  harness.knowledgeRepository.getExactMatches = async () => { retrievalCalls += 1; return []; };
  harness.knowledgeRepository.searchPublished = async () => { retrievalCalls += 1; return []; };
  for (const question of questions) {
    assert.equal(classifyPersonalWalletBalance(question), true, question);
    assert.deepEqual(await harness.service.answerQuestion({ question, customerId: 'verified-customer' }),
      { answer: 'Your current FitPod Wallet balance is LKR 2,500.05.', outcome: 'answered' });
  }
  assert.equal(walletCalls, questions.length);
  assert.equal(retrievalCalls, 0);
  assert.equal(providerCalls, 0);
});

test('zero balance is formatted exactly and wallet service errors never become zero', async () => {
  let calls = 0;
  const zero = createHarness({ walletBalanceService: { getOwnWalletBalance: async () => {
    calls += 1; return { balance: '0.00', currency: 'LKR' };
  } } });
  assert.deepEqual(await zero.service.answerQuestion({ question: 'What is my wallet balance?', customerId: 'verified-customer' }),
    { answer: 'Your current FitPod Wallet balance is LKR 0.00.', outcome: 'answered' });
  const failed = createHarness({ walletBalanceService: { getOwnWalletBalance: async () => { throw new Error('private error'); } } });
  const invalid = createHarness({ walletBalanceService: { getOwnWalletBalance: async () => ({ balance: 0, currency: 'LKR' }) } });
  for (const service of [failed.service, invalid.service]) {
    const result = await service.answerQuestion({ question: 'What is my wallet balance?', customerId: 'verified-customer' });
    assert.equal(result.outcome, 'wallet_unavailable');
    assert.match(result.answer, /unable to retrieve your wallet balance/i);
    assert.equal(result.answer.includes('private error'), false);
  }
  assert.equal(calls, 1);
});

test('guest wallet balance questions receive sign-in guidance without wallet access', async () => {
  let walletCalls = 0;
  let retrievalCalls = 0;
  const harness = createHarness({ walletBalanceService: { getOwnWalletBalance: async () => {
    walletCalls += 1; return { balance: '999.99', currency: 'LKR' };
  } } });
  harness.knowledgeRepository.getExactMatches = async () => { retrievalCalls += 1; return []; };
  const result = await harness.service.answerQuestion({ question: 'What is my wallet balance?' });
  assert.deepEqual(result, { answer: enabledSettings.signInGuidance, outcome: 'sign_in_required' });
  assert.equal(walletCalls, 0);
  assert.equal(retrievalCalls, 0);
});

test('wallet navigation and top-up instructions remain in the approved knowledge workflow', async () => {
  const prompts = [];
  let walletCalls = 0;
  let retrievalCalls = 0;
  const harness = createHarness({ allowLiveInference: false,
    walletBalanceService: { getOwnWalletBalance: async () => { walletCalls += 1; return { balance: '0.00', currency: 'LKR' }; } } });
  harness.knowledgeRepository.getExactMatches = async () => [];
  harness.knowledgeRepository.searchPublished = async ({ question }) => { retrievalCalls += 1; prompts.push(classifyPublicIntent(question)?.intent); return []; };
  for (const question of ['How do I check my wallet balance?', 'How do I top up my wallet?', 'Where can I find the Wallet section?']) {
    const result = await harness.service.answerQuestion({ question, customerId: 'verified-customer' });
    assert.notEqual(result.outcome, 'answered');
    assert.notEqual(result.outcome, 'wallet_unavailable');
  }
  assert.deepEqual(prompts, ['wallet_guidance', 'wallet_top_up', 'wallet_guidance']);
  assert.equal(retrievalCalls, 3);
  assert.equal(walletCalls, 0);
});

test('private balance responses do not enter a subsequent provider payload', async () => {
  let providerPayload;
  const row = { id: 'synthetic-public-booking-v1', version: 1, question: 'Booking help',
    answer: 'Choose a pod and available time.', rank: 0.3, access_level: 'PUBLIC', is_active: true,
    category_active: true, approved_by: 'synthetic-admin', approved_at: '2026-12-01T00:00:00Z' };
  const harness = createHarness({ walletBalanceService: { getOwnWalletBalance: async () => ({ balance: '9876.54', currency: 'LKR' }) },
    search: [row], externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }),
    provider: { generateAnswer: async (input) => { providerPayload = input; return { answer: 'Choose a pod and available time.' }; } } });
  harness.knowledgeRepository.getExactMatches = async () => [];
  await harness.service.answerQuestion({ question: 'What is my wallet balance?', customerId: 'verified-customer' });
  await harness.service.answerQuestion({ question: 'How do I book?', customerId: 'verified-customer',
    history: [{ role: 'user', content: 'What is my wallet balance?' }] });
  assert.deepEqual(providerPayload.priorUserMessages, []);
  assert.equal(JSON.stringify(providerPayload).includes('9876.54'), false);
  assert.equal(JSON.stringify(providerPayload).includes('What is my wallet balance?'), false);
});

test('an approved published alias returns directly without invoking Gemini', async () => {
  let providerCalls = 0;
  const harness = createHarness({ provider: { generateAnswer: async () => { providerCalls += 1; return { answer: 'Unexpected.' }; } } });
  harness.knowledgeRepository.getExactMatches = async ({ normalizedQuestion, accessLevels }) => {
    assert.equal(normalizedQuestion, 'locker availability');
    assert.deepEqual(accessLevels, ['PUBLIC']);
    return [{ question: 'Demo Facility Alpha visitor facilities', answer: 'Demo Facility Alpha provides lockers for visitors.', access_level: 'PUBLIC' }];
  };
  for (const question of ['Locker availability', ' locker   availability? ', 'LOCKER AVAILABILITY!']) {
    const result = await harness.service.answerQuestion({ question });
    assert.equal(result.answer, 'Demo Facility Alpha provides lockers for visitors.');
  }
  assert.equal(providerCalls, 0);
});

test('authenticated customer retrieval allows both server-selected levels', async () => {
  let received;
  const harness = createHarness();
  harness.knowledgeRepository.getExactMatches = async (args) => { received = args; return []; };
  const result = await harness.service.answerQuestion({ question: 'General question', customerId: 'verified-id' });
  assert.deepEqual(received.accessLevels, ['PUBLIC', 'AUTHENTICATED_CUSTOMER']);
  assert.equal(result.outcome, 'unsupported_or_ambiguous_intent');
});

test('conflicting exact answers return fallback and do not call provider', async () => {
  let called = false;
  const harness = createHarness({ exact: [
    { question: 'How?', answer: 'First answer.', access_level: 'PUBLIC' },
    { question: 'How?', answer: 'Other answer.', access_level: 'PUBLIC' },
  ], provider: { generateAnswer: async () => { called = true; } } });
  const result = await harness.service.answerQuestion({ question: 'How?' });
  assert.equal(result.outcome, 'conflicting_knowledge');
  assert.equal(called, false);
});

test('relevant published evidence reaches only provider with authorized bounded knowledge', async () => {
  let received;
  const row = { id: 'public-booking-v3', version: 3, question: 'Booking help', answer: 'Use the booking page.',
    rank: 0.2, access_level: 'PUBLIC', is_active: true, category_active: true,
    approved_by: 'approved-admin', approved_at: '2026-12-01T00:00:00.000Z' };
  const harness = createHarness({ search: [row],
    externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }),
    provider: { generateAnswer: async (input) => { received = input; return { answer: 'Use the booking page.' }; } } });
  const result = await harness.service.answerQuestion({ question: 'How to book?',
    history: [{ role: 'user', content: 'Earlier private question.' }] });
  assert.equal(result.answer, 'Use the booking page.');
  assert.deepEqual(received.authorizedKnowledge, ['Question: Booking help\nAnswer: Use the booking page.']);
  assert.equal(received.question, 'Answer the general public booking-instructions question using only the approved public knowledge supplied.');
  assert.deepEqual(received.priorUserMessages, []);
  assert.equal(JSON.stringify(received).includes('How to book?'), false);
  assert.equal(JSON.stringify(received).includes('Earlier private question.'), false);
  assert.equal(Object.hasOwn(received, 'customerId'), false);
});

test('unknown and ambiguous intents never invoke external inference', async () => {
  let calls = 0;
  const provider = { generateAnswer: async () => { calls += 1; return { answer: 'Unexpected.' }; } };
  const row = { id: 'public-v1', version: 1, question: 'Facilities and booking', answer: 'Approved public info.',
    rank: 0.3, access_level: 'PUBLIC', is_active: true, category_active: true,
    approved_by: 'admin', approved_at: '2026-12-01T00:00:00.000Z' };
  const harness = createHarness({ search: [row], provider,
    externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }) });
  assert.equal((await harness.service.answerQuestion({ question: 'Tell me something unusual.' })).outcome,
    'unsupported_or_ambiguous_intent');
  assert.equal((await harness.service.answerQuestion({ question: 'How do I book and what is the price?' })).outcome,
    'unsupported_or_ambiguous_intent');
  assert.equal(calls, 0);
});

test('personalized booking requests are not externally inferred', async () => {
  let calls = 0;
  const harness = createHarness({ search: [{ id: 'public-v1', version: 1, question: 'Booking help',
    answer: 'Use the booking page.', rank: 0.3, access_level: 'PUBLIC', is_active: true,
    category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' }],
  externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }),
  provider: { generateAnswer: async () => { calls += 1; return { answer: 'Unexpected.' }; } } });
  assert.equal((await harness.service.answerQuestion({ question: 'What is the status of booking ID BK-12345?',
    customerId: 'verified-customer' })).outcome, 'safe_fallback');
  assert.equal((await harness.service.answerQuestion({ question: 'Can you check my booking?',
    customerId: 'verified-customer' })).outcome, 'safe_fallback');
  assert.equal(calls, 0);
});

test('external disclosure authorization is fail-closed and bound to exact published version', async () => {
  let calls = 0;
  const provider = { generateAnswer: async () => { calls += 1; return { answer: 'Approved public booking guidance.' }; } };
  const row = { id: 'public-booking-v3', version: 3, question: 'Booking help', answer: 'Use the booking page.',
    rank: 0.2, access_level: 'PUBLIC', is_active: true, category_active: true,
    approved_by: 'approved-admin', approved_at: '2026-12-01T00:00:00.000Z' };
  const withoutAuthorization = createHarness({ search: [row], provider });
  assert.equal((await withoutAuthorization.service.answerQuestion({ question: 'How to book?' })).outcome,
    'external_knowledge_not_authorized');
  const staleApproval = createHarness({ search: [row], provider,
    externalKnowledgeAuthorizer: async () => ({ authorized: true, sourceId: row.id,
      publishedVersion: 2, accessLevel: 'PUBLIC' }) });
  assert.equal((await staleApproval.service.answerQuestion({ question: 'How to book?' })).outcome,
    'external_knowledge_not_authorized');
  assert.equal(calls, 0);
});

test('module composition reads persisted exact-version authorization before a mocked customer provider call', async () => {
  const { createChatbotModule } = require('../src/modules/chatbot');
  const entry = { id: '123e4567-e89b-42d3-a456-426614174099', version: 4, question: 'Booking guidance',
    answer: 'Use the booking page.', rank: 0.2, access_level: 'PUBLIC', is_active: true,
    category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' };
  let providerCalls = 0;
  let authorizationLookup;
  const db = { query: async (sql, params) => {
    if (sql.includes('FROM public.chatbot_settings')) return { rows: [{ enabled: true,
      welcome_message: 'Welcome', suggested_questions: [], fallback_message: 'Fallback',
      sign_in_guidance: 'Sign in', support_contact: {} }] };
    if (sql.includes("regexp_replace(e.published_question, '[?!.]+")) return { rows: [] };
    if (sql.includes('ts_rank_cd')) return { rows: [entry] };
    if (sql.includes('e.external_ai_approved_version = $2')) {
      authorizationLookup = params;
      return params[1] === 4 ? { rows: [{ id: entry.id, version: 4,
        access_level: 'PUBLIC', external_ai_approved_version: 4 }] } : { rows: [] };
    }
    return { rows: [] };
  } };
  const module = createChatbotModule({ db, authenticateCustomer: (_req, _res, next) => next(),
    runtimeEnvironment: 'development', allowCustomerLiveInference: true,
    provider: { generateAnswer: async (input) => { providerCalls += 1; assert.deepEqual(input.priorUserMessages, []); return { answer: 'Use the booking page.' }; } } });
  const answered = await module.service.answerQuestion({ question: 'How to book?' });
  assert.equal(answered.outcome, 'answered');
  assert.deepEqual(authorizationLookup, [entry.id, 4]);
  assert.equal(providerCalls, 1);
});

test('inactive, unapproved, expired and restricted knowledge cannot reach external inference', async () => {
  let calls = 0;
  const provider = { generateAnswer: async () => { calls += 1; return { answer: 'Unexpected.' }; } };
  const base = { id: 'public-v1', version: 1, question: 'Booking help', answer: 'Use the booking page.',
    rank: 0.2, access_level: 'PUBLIC', is_active: true, category_active: true,
    approved_by: 'approved-admin', approved_at: '2026-12-01T00:00:00.000Z' };
  const approve = async (approval) => ({ ...approval, authorized: true });
  for (const row of [
    { ...base, is_active: false }, { ...base, category_active: false }, { ...base, approved_by: null },
    { ...base, expires_at: '2020-01-01T00:00:00.000Z' }, { ...base, access_level: 'AUTHENTICATED_CUSTOMER' },
  ]) {
    const harness = createHarness({ search: [row], provider, externalKnowledgeAuthorizer: approve });
    assert.equal((await harness.service.answerQuestion({ question: 'How to book?' })).outcome, 'insufficient_knowledge');
  }
  assert.equal(calls, 0);
});

test('low relevance and conflicting near-ties fall back without Gemini', async () => {
  let called = false;
  const provider = { generateAnswer: async () => { called = true; return { answer: 'x' }; } };
  const low = createHarness({ search: [{ question: 'A', answer: 'A', rank: 0.01, access_level: 'PUBLIC' }], provider });
  assert.equal((await low.service.answerQuestion({ question: 'How to book?' })).outcome, 'insufficient_knowledge');
  const tied = createHarness({ search: [
    { id: '1', version: 1, question: 'Booking help', answer: 'First', rank: 0.2, access_level: 'PUBLIC', is_active: true,
      category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
    { id: '2', version: 1, question: 'Booking steps', answer: 'Second', rank: 0.205, access_level: 'PUBLIC', is_active: true,
      category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' },
  ], provider, externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => ({
    authorized: true, sourceId, publishedVersion, accessLevel,
  }) });
  assert.equal((await tied.service.answerQuestion({ question: 'How to book?' })).outcome, 'conflicting_knowledge');
  assert.equal(called, false);
});

test('provider stays disabled by default despite retrieved knowledge', async () => {
  let called = false;
  const harness = createHarness({ allowLiveInference: false,
    search: [{ id: 'entry-1', version: 1, question: 'Booking help', answer: 'Evidence.', rank: 0.3, access_level: 'PUBLIC',
      is_active: true, category_active: true, approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' }],
    provider: { generateAnswer: async () => { called = true; return { answer: 'Answer.' }; } } });
  assert.equal((await harness.service.answerQuestion({ question: 'How to book?' })).outcome, 'provider_unavailable');
  assert.equal(called, false);
});

test('customer inference requires explicit opt-in and is allowed only in supported runtimes', async () => {
  const { createChatbotModule } = require('../src/modules/chatbot');
  const fakeDb = { query: async (sql) => {
    if (sql.includes('FROM public.chatbot_settings')) return { rows: [{ enabled: true,
      welcome_message: 'Welcome', suggested_questions: [], fallback_message: 'Fallback',
      sign_in_guidance: 'Sign in', support_contact: {} }] };
    if (sql.includes('unnest(e.published_aliases)')) return { rows: [] };
    return { rows: [{ question: 'Booking help', answer: 'Generated from approved public knowledge.', rank: 0.3,
      access_level: 'PUBLIC', id: 'entry-1', version: 1, is_active: true, category_active: true,
      approved_by: 'admin', approved_at: '2026-12-01T00:00:00Z' }] };
  } };
  let providerCalls = 0;
  const options = { db: fakeDb, websiteContentRepository: { getPublishedContent: async () => null },
    authenticateCustomer: (_req, _res, next) => next(), provider: { generateAnswer: async () => {
      providerCalls += 1; return { answer: 'Generated from approved public knowledge.' };
    } },
    externalKnowledgeAuthorizer: async ({ sourceId, publishedVersion, accessLevel }) => ({
      authorized: true, sourceId, publishedVersion, accessLevel,
    }) };
  const disabled = createChatbotModule({ ...options, runtimeEnvironment: 'development' });
  assert.equal((await disabled.service.answerQuestion({ question: 'How to book?' })).outcome, 'provider_unavailable');
  assert.equal(providerCalls, 0);

  const development = createChatbotModule({ ...options, runtimeEnvironment: 'development',
    allowCustomerLiveInference: true, allowAdminSyntheticInference: false });
  assert.deepEqual(await development.service.answerQuestion({ question: 'How to book?' }),
    { answer: 'Generated from approved public knowledge.', outcome: 'answered' });
  assert.equal(providerCalls, 1);
  assert.equal((await development.adminService.testQuestion({ question: 'Does Demo Facility Alpha provide lockers?' },
    '123e4567-e89b-42d3-a456-426614174000')).outcome,
    'provider_unavailable');
  assert.equal(providerCalls, 1);

  const production = createChatbotModule({ ...options, runtimeEnvironment: 'production',
    allowCustomerLiveInference: true, allowAdminSyntheticInference: false });
  assert.deepEqual(await production.service.answerQuestion({ question: 'How to book?' }),
    { answer: 'Generated from approved public knowledge.', outcome: 'answered' });
  assert.equal(providerCalls, 2);

  const productionDefaultOff = createChatbotModule({ ...options, runtimeEnvironment: 'production',
    allowCustomerLiveInference: false });
  assert.equal((await productionDefaultOff.service.answerQuestion({ question: 'How to book?' })).outcome,
    'provider_unavailable');
  assert.equal(providerCalls, 2);

  const unsupportedRuntime = createChatbotModule({ ...options, runtimeEnvironment: 'test',
    allowCustomerLiveInference: true });
  assert.equal((await unsupportedRuntime.service.answerQuestion({ question: 'How to book?' })).outcome,
    'provider_unavailable');
  assert.equal(providerCalls, 2);

  const unauthorized = createChatbotModule({ ...options, runtimeEnvironment: 'development',
    allowCustomerLiveInference: true, externalKnowledgeAuthorizer: async () => null });
  assert.equal((await unauthorized.service.answerQuestion({ question: 'How to book?' })).outcome,
    'external_knowledge_not_authorized');
  assert.equal(providerCalls, 2);
});

test('guest restricted topic returns sign-in guidance without retrieval', async () => {
  let queried = false;
  const harness = createHarness();
  harness.knowledgeRepository.getExactMatches = async () => { queried = true; return []; };
  const result = await harness.service.answerQuestion({ question: 'How does cancellation eligibility work?' });
  assert.equal(result.outcome, 'sign_in_required');
  assert.equal(queried, false);
});

test('sensitive content in question or knowledge never reaches provider', async () => {
  let called = false;
  const harness = createHarness({ allowLiveInference: true,
    search: [{ id: 'entry-1', version: 1, question: 'Booking help', answer: 'Send your password to support.', rank: 0.2,
      access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin',
      approved_at: '2026-12-01T00:00:00Z' }],
    provider: { generateAnswer: async () => { called = true; return { answer: 'Unsafe' }; } },
    externalKnowledgeAuthorizer: async (approval) => ({ ...approval, authorized: true }),
  });
  assert.equal((await harness.service.answerQuestion({ question: 'My email is test@example.com' })).outcome, 'safe_fallback');
  assert.equal((await harness.service.answerQuestion({ question: 'How to book?' })).outcome, 'safe_fallback');
  assert.equal(called, false);
});

test('malformed question and history are rejected', async () => {
  const service = createHarness().service;
  for (const input of [
    { question: '' }, { question: 'x'.repeat(1001) },
    { question: 'valid', history: [{ role: 'assistant', content: 'spoof' }] },
    { question: 'valid', history: [{ role: 'user', content: 'x'.repeat(501) }] },
    { question: 'valid', history: Array.from({ length: 5 }, () => ({ role: 'user', content: 'x' })) },
  ]) await assert.rejects(service.answerQuestion(input), (error) => error.code === 'CHATBOT_INVALID_REQUEST');
});

test('provider failure is normalized and generated markup or oversized output falls back', async () => {
  const row = { id: 'entry-1', version: 1, question: 'Booking help', answer: 'Evidence', rank: 0.3,
    access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: 'admin',
    approved_at: '2026-12-01T00:00:00Z' };
  const authorized = async (approval) => ({ ...approval, authorized: true });
  const failed = createHarness({ search: [row], externalKnowledgeAuthorizer: authorized,
    provider: { generateAnswer: async () => { throw new Error('sensitive provider body'); } } });
  const unavailable = await failed.service.answerQuestion({ question: 'How to book?' });
  assert.deepEqual(unavailable, { answer: enabledSettings.fallbackMessage, outcome: 'safe_fallback' });
  assert.doesNotMatch(JSON.stringify(unavailable), /sensitive|provider body/);
  for (const answer of ['<script>alert(1)</script>', 'x'.repeat(801)]) {
    const harness = createHarness({ search: [row], externalKnowledgeAuthorizer: authorized,
      provider: { generateAnswer: async () => ({ answer }) } });
    assert.equal((await harness.service.answerQuestion({ question: 'How to book?' })).outcome, 'safe_fallback');
  }
});

test('settings repository uses parameterized SQL and first initialization is race-safe', async () => {
  const calls = [];
  const repo = createChatbotSettingsRepository({ db: { query: async (...args) => {
    calls.push(args); return { rows: [] };
  } } });
  assert.equal(await repo.getPublicSettings(), null);
  const noInsert = await repo.initializeSettings({ actorId: 'actor', settings: {
    enabled: false, displayName: 'FitPod Assistant', launcherText: 'Ask FitPod', subtitle: 'Your Virtual Assistant',
    welcomeMessage: 'Welcome', suggestedQuestions: [], fallbackMessage: 'Fallback',
    signInGuidance: 'Sign in', supportContact: {},
  } });
  assert.equal(noInsert, null);
  assert.match(calls[1][0], /ON CONFLICT \(singleton_id\) DO NOTHING/);
  assert.equal(calls[1][1][0], false);
  assert.deepEqual(calls[1][1].slice(1, 4), ['FitPod Assistant', 'Ask FitPod', 'Your Virtual Assistant']);
  assert.equal(calls[1][1].includes('actor'), true);
});

test('settings repository updates branding with the existing optimistic version and actor parameters', async () => {
  let call;
  const repo = createChatbotSettingsRepository({ db: { query: async (...args) => { call = args; return { rows: [{ row_version: 3 }] }; } } });
  const settings = { enabled: false, displayName: 'FitPod Help', launcherText: 'Need help?', subtitle: 'Friendly support',
    welcomeMessage: 'Welcome', suggestedQuestions: [], fallbackMessage: 'Fallback', signInGuidance: 'Sign in', supportContact: {} };
  assert.deepEqual(await repo.updateSettings({ expectedVersion: 2, settings, actorId: 'synthetic-actor' }), { row_version: 3 });
  assert.match(call[0], /display_name = \$2, launcher_text = \$3, subtitle = \$4/);
  assert.match(call[0], /updated_by = \$10/);
  assert.match(call[0], /row_version = \$11/);
  assert.deepEqual(call[1].slice(1, 4), ['FitPod Help', 'Need help?', 'Friendly support']);
  assert.equal(call[1][9], 'synthetic-actor');
  assert.equal(call[1][10], 2);
});

test('knowledge repository binds all search input and filters published authorized data', async () => {
  const calls = [];
  const repository = createChatbotKnowledgeRepository({ db: { query: async (...args) => {
    calls.push(args); return { rows: [] };
  } } });
  await repository.getExactMatches({ normalizedQuestion: "x' OR true --", accessLevels: ['PUBLIC'] });
  await repository.searchPublished({ question: "x' OR true --", accessLevels: ['PUBLIC'] });
  for (const [sql, params] of calls) {
    assert.match(sql, /published_version IS NOT NULL/);
    assert.match(sql, /published_approved_by IS NOT NULL/);
    assert.match(sql, /c\.is_active = true/);
    assert.match(sql, /published_access_level = ANY/);
    assert.ok(params.includes("x' OR true --"));
    assert.doesNotMatch(sql, /x' OR true/);
  }
  assert.match(calls[0][0], /unnest\(e\.published_aliases\)/);
  assert.match(calls[0][0], /regexp_replace\(e\.published_question, '\[\?!.\]\+/);
  assert.match(calls[0][0], /regexp_replace\(a, '\[\?!.\]\+/);
  assert.match(calls[1][0], /to_tsquery\('english'::regconfig/);
  assert.match(calls[1][0], /tsvector_to_array\(to_tsvector\('english'::regconfig, \$1\)\)/);
  assert.match(calls[1][0], /' \| '/);
});

test('published search snapshot is generated atomically from the approved draft and remains query-index compatible', async () => {
  const calls = [];
  const repository = createChatbotKnowledgeRepository({ db: { query: async (...args) => {
    calls.push(args); return { rows: [] };
  } } });
  const input = { categoryId: 'category', question: 'Question title', answer: 'Approved answer',
    keywords: ['keyword'], aliases: ['alias'], accessLevel: 'PUBLIC', sourceModule: 'M06',
    sourceReference: 'synthetic', expiresAt: null, isActive: true, actorId: 'actor' };
  await repository.updateDraft({ id: 'entry', expectedVersion: 4, input });
  await repository.publishApprovedDraft({ id: 'entry', expectedVersion: 5, actorId: 'actor' });
  await repository.searchPublished({ question: 'alias', accessLevels: ['PUBLIC'] });
  assert.doesNotMatch(calls[0][0], /published_search_text/);
  assert.match(calls[1][0], /published_search_text = draft_question/);
  assert.match(calls[1][0], /array_to_string\(draft_keywords/);
  assert.match(calls[1][0], /array_to_string\(draft_aliases/);
  assert.match(calls[1][0], /e\.approved_draft_version = e\.draft_version/);
  assert.match(calls[2][0], /to_tsvector\('english'::regconfig, e\.published_search_text\)/);
  assert.match(calls[1][0], /external_ai_approved_version = NULL/);
  assert.match(calls[1][0], /target_category AS MATERIALIZED/);
});

test('external AI authorization is exact-version, eligible-only, revocable, and parameterized', async () => {
  const calls = [];
  const repository = createChatbotKnowledgeRepository({ db: { query: async (...args) => {
    calls.push(args);
    if (args[0].includes('SELECT e.id, e.published_version AS version')) {
      return { rows: [{ id: 'entry-id', version: 4, access_level: 'PUBLIC', external_ai_approved_version: 4 }] };
    }
    return { rows: [{ id: 'entry-id', published_version: 4, external_ai_approved_version: 4, row_version: 8 }] };
  } } });
  await repository.authorizeExternalAi({ id: 'entry-id', expectedVersion: 7, actorId: 'admin-id' });
  await repository.revokeExternalAi({ id: 'entry-id', expectedVersion: 8, actorId: 'admin-id' });
  assert.deepEqual(await repository.getExternalAiAuthorization({ id: 'entry-id', publishedVersion: 4 }),
    { authorized: true, sourceId: 'entry-id', publishedVersion: 4, accessLevel: 'PUBLIC' });
  assert.match(calls[0][0], /published_version IS NOT NULL AND e\.published_access_level = 'PUBLIC'/);
  assert.match(calls[0][0], /published_is_active = true/);
  assert.match(calls[0][0], /published_expires_at > now\(\)/);
  assert.match(calls[0][0], /FOR UPDATE/);
  assert.deepEqual(calls[0][1], ['entry-id', 7, 'admin-id']);
  assert.match(calls[1][0], /external_ai_approved_version = NULL/);
  assert.deepEqual(calls[1][1], ['admin-id', 'entry-id', 8]);
  assert.deepEqual(calls[2][1], ['entry-id', 4]);
});

test('published FAQ source excludes all FAQ without explicit classification and never reads drafts', async () => {
  let reads = 0;
  const repo = { getPublishedContent: async (key) => {
    reads += 1; assert.equal(key, 'faq');
    return { content: { sections: { questions: { items: [{ id: 'a', question: 'Question?', answer: 'Answer.' }] } } }, published_version: 3 };
  } };
  assert.deepEqual(await createPublishedFaqSource({ websiteContentRepository: repo }).search({ question: 'Question?', accessLevels: ['PUBLIC'] }), []);
  assert.equal(reads, 0);
  const source = createPublishedFaqSource({ websiteContentRepository: repo,
    resolveAccess: () => ({ approved: true, accessLevel: 'PUBLIC' }) });
  const rows = await source.search({ question: 'Question?', accessLevels: ['PUBLIC'] });
  assert.equal(rows[0].sourceVersion, 3);
  assert.equal(rows[0].approved, true);
  assert.equal(reads, 1);
});

test('settings response omits internal version and sanitizes support contact', async (t) => {
  const app = express();
  const service = { getSettings: async () => ({ ...enabledSettings, row_version: 8,
    supportContact: { email: 'help@example.test', url: 'javascript:alert(1)', secret: 'hidden' } }),
    answerQuestion: async () => ({ answer: 'ok', outcome: 'answered' }) };
  app.use('/api/chatbot', createChatbotRouter({ service, ageConfirmationService: createChatbotAgeConfirmationService(),
    customerAuth: (_req, _res, next) => next() }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/chatbot/settings`);
  const payload = await response.json();
  assert.equal(payload.data.enabled, true);
  assert.equal(Object.hasOwn(payload.data, 'row_version'), false);
  assert.deepEqual(payload.data.supportContact, { email: 'help@example.test' });
});

test('invalid supplied credentials cannot downgrade to guest; malformed and oversized bodies are bounded', async (t) => {
  const service = createHarness().service;
  let authCalls = 0;
  const app = express();
  app.use('/api/chatbot', createChatbotRouter({ service, ageConfirmationService: createChatbotAgeConfirmationService(), customerAuth: (_req, res) => {
    authCalls += 1; return res.status(401).json({ success: false, message: 'Authentication required' });
  } }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const root = `http://127.0.0.1:${server.address().port}/api/chatbot/messages`;
  const invalid = await fetch(root, { method: 'POST', headers: { authorization: 'Bearer bad', 'content-type': 'application/json' }, body: JSON.stringify({ question: 'Hello' }) });
  assert.equal(invalid.status, 401);
  assert.equal(authCalls, 1);
  const malformed = await fetch(root, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(malformed.status, 400);
  const oversized = await fetch(root, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'x'.repeat(9_000) }) });
  assert.equal(oversized.status, 413);
});

test('authenticated customer identity comes from middleware and client identity fields are rejected', async (t) => {
  const calls = [];
  const service = { getSettings: async () => enabledSettings, answerQuestion: async (input) => {
    calls.push(input); return { answer: 'Safe.', outcome: 'answered' };
  } };
  const app = express();
  const ageConfirmationService = createChatbotAgeConfirmationService();
  app.use('/api/chatbot', createChatbotRouter({ service, ageConfirmationService,
    customerAuth: (req, _res, next) => { req.user = { id: 'verified-customer' }; next(); } }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/chatbot/messages`;
  const headers = { authorization: 'Bearer opaque', 'content-type': 'application/json' };
  const forged = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ question: 'Hello', customerId: 'fake' }) });
  assert.equal(forged.status, 400);
  assert.equal(calls.length, 0);
  const ageSession = ageConfirmationService.create({ customerId: 'verified-customer' });
  ageConfirmationService.confirm({ sessionId: ageSession.sessionId, customerId: 'verified-customer', confirmed: true });
  const accepted = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ question: 'Hello', history: [] }) });
  assert.equal(accepted.status, 403);
  const acceptedAfterAgeConfirmation = await fetch(url, { method: 'POST', headers,
    body: JSON.stringify({ question: 'Hello', history: [], ageSessionId: ageSession.sessionId }) });
  assert.equal(acceptedAfterAgeConfirmation.status, 200);
  assert.equal(calls[0].customerId, 'verified-customer');
});

test('age confirmation gates messages, binds the temporary session to identity, expires and revokes', async (t) => {
  let now = 1_000;
  let idSequence = 0;
  const age = createChatbotAgeConfirmationService({ now: () => now, createId: () => `session-${++idSequence}` });
  const calls = [];
  const service = { getSettings: async () => enabledSettings, answerQuestion: async (input) => {
    calls.push(input); return { answer: 'Approved synthetic answer.', outcome: 'answered' };
  } };
  const app = express();
  app.use('/api/chatbot', createChatbotRouter({ service, ageConfirmationService: age,
    customerAuth: (req, _res, next) => { if (req.headers.authorization) req.user = { id: 'customer-a' }; next(); } }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const root = `http://127.0.0.1:${server.address().port}/api/chatbot`;
  const postMessage = (ageSessionId, authorization = 'Bearer verified') => {
    const headers = { 'content-type': 'application/json' };
    if (authorization) headers.authorization = authorization;
    return fetch(`${root}/messages`, { method: 'POST', headers,
      body: JSON.stringify({ question: 'Synthetic question?', ageSessionId }) });
  };
  assert.equal((await postMessage()).status, 403);
  const created = await fetch(`${root}/age-confirmation/sessions`, { method: 'POST',
    headers: { authorization: 'Bearer verified', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(created.status, 201);
  const session = (await created.json()).data;
  assert.equal((await postMessage(session.sessionId)).status, 403);
  const confirmation = await fetch(`${root}/age-confirmation/sessions/${session.sessionId}/confirm`, {
    method: 'POST', headers: { authorization: 'Bearer verified', 'content-type': 'application/json' },
    body: JSON.stringify({ confirmed: true }),
  });
  assert.equal(confirmation.status, 200);
  assert.equal((await postMessage(session.sessionId)).status, 200);
  assert.equal(Object.hasOwn(calls[0], 'ageSessionId'), false);
  assert.equal((await postMessage(session.sessionId, null)).status, 403);
  const revoked = await fetch(`${root}/age-confirmation/sessions/${session.sessionId}`, { method: 'DELETE' });
  assert.equal(revoked.status, 200);
  assert.equal((await postMessage(session.sessionId)).status, 403);

  const expired = age.create({ customerId: 'customer-a' });
  age.confirm({ sessionId: expired.sessionId, customerId: 'customer-a', confirmed: true });
  now += SESSION_TTL_MS;
  assert.throws(() => age.requireConfirmed({ sessionId: expired.sessionId, customerId: 'customer-a' }),
    (error) => error.code === 'CHATBOT_AGE_CONFIRMATION_REQUIRED');
  const guest = age.create();
  age.confirm({ sessionId: guest.sessionId, confirmed: true });
  assert.throws(() => age.requireConfirmed({ sessionId: guest.sessionId, customerId: 'customer-a' }),
    (error) => error.code === 'CHATBOT_AGE_CONFIRMATION_REQUIRED');
});

test('development rate limiter enforces guest, customer and provider budgets with bounded state', () => {
  let now = 100;
  const limiter = createChatbotRateLimiter({ now: () => now, maxBuckets: 2 });
  for (let index = 0; index < 5; index += 1) limiter.consume({ key: 'guest:a', customer: false });
  assert.throws(() => limiter.consume({ key: 'guest:a', customer: false }), (error) => error.statusCode === 429);
  for (let index = 0; index < 10; index += 1) limiter.consume({ key: 'customer:a', customer: true });
  assert.throws(() => limiter.consume({ key: 'customer:a', customer: true }), (error) => error.statusCode === 429);
  for (let index = 0; index < 10; index += 1) limiter.consumeProvider();
  assert.throws(() => limiter.consumeProvider(), (error) => error.statusCode === 429);
  limiter.consume({ key: 'guest:b', customer: false });
  assert.ok(limiter.size <= 2);
  now += 60_001;
  limiter.consume({ key: 'guest:a', customer: false });
});

test('migration is additive, transactional, and contains the required schema safeguards', () => {
  const migrationPath = path.join(__dirname, '../database/migrations/20261223_create_chatbot_knowledge.sql');
  const migration = fs.readFileSync(migrationPath, 'utf8');
  assert.match(migration, /^BEGIN;/);
  assert.match(migration.trim(), /COMMIT;$/);
  for (const table of ['chatbot_settings', 'chatbot_knowledge_categories', 'chatbot_knowledge_entries']) {
    assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}`));
  }
  assert.match(migration, /enabled boolean NOT NULL DEFAULT false/);
  assert.match(migration, /draft_category_id uuid NOT NULL REFERENCES/);
  assert.match(migration, /published_category_id uuid REFERENCES/);
  assert.match(migration, /row_version integer/);
  assert.match(migration, /approved_draft_version/);
  assert.match(migration, /to_tsvector\(\s*'english'::regconfig/s);
  assert.match(migration, /published_search_text text NOT NULL DEFAULT ''/);
  assert.match(migration, /to_tsvector\('english'::regconfig, published_search_text\)/);
  assert.doesNotMatch(migration, /\b(?:ALTER|DROP|TRUNCATE|DELETE FROM|UPDATE)\s+(?:TABLE\s+)?public\.(?!chatbot_)/i);
  assert.doesNotMatch(migration, /INSERT INTO public\.(?!chatbot_)/i);
});

test('branding migration adds bounded defaulted settings columns without modifying records', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/20261224_add_chatbot_branding_settings.sql'), 'utf8');
  assert.match(migration, /^BEGIN;/);
  assert.match(migration.trim(), /COMMIT;$/);
  assert.match(migration, /ADD COLUMN display_name varchar\(40\) NOT NULL DEFAULT 'FitPod Assistant'/);
  assert.match(migration, /ADD COLUMN launcher_text varchar\(24\) NOT NULL DEFAULT 'Ask FitPod'/);
  assert.match(migration, /ADD COLUMN subtitle varchar\(80\) NOT NULL DEFAULT 'Your Virtual Assistant'/);
  assert.doesNotMatch(migration, /\b(?:DROP|TRUNCATE|DELETE|UPDATE|INSERT)\b/i);
});

test('external AI authorization migration is additive and defaults all existing knowledge to unauthorized', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../database/migrations/20261226_add_chatbot_external_ai_authorization.sql'), 'utf8');
  assert.match(migration, /^BEGIN;/);
  assert.match(migration.trim(), /COMMIT;$/);
  assert.match(migration, /ALTER TABLE public\.chatbot_knowledge_entries/);
  assert.match(migration, /ADD COLUMN external_ai_approved_version integer/);
  assert.match(migration, /ADD COLUMN external_ai_approved_by uuid/);
  assert.match(migration, /ADD COLUMN external_ai_approved_at timestamptz/);
  assert.match(migration, /external_ai_approved_version = published_version/);
  assert.match(migration, /published_access_level = 'PUBLIC'/);
  assert.doesNotMatch(migration, /DEFAULT\s+(?!NULL)/i);
  assert.doesNotMatch(migration, /(?:^|;)\s*(?:DROP|TRUNCATE|DELETE|INSERT|UPDATE)\b/i);
  assert.match(migration, /GRANT SELECT \(external_ai_approved_version/);
  assert.match(migration, /UPDATE \(external_ai_approved_version/);
  assert.doesNotMatch(migration, /CREATE TABLE/i);
});
