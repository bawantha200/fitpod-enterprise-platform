'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { createChatbotService, DEFAULTS } = require('../src/modules/chatbot/services/chatbotService');
const { createChatbotRateLimiter } = require('../src/modules/chatbot/services/chatbotRateLimiter');
const { createChatbotKnowledgeRepository } = require('../src/modules/chatbot/repositories/chatbotKnowledgeRepository');
const { createChatbotSettingsRepository } = require('../src/modules/chatbot/repositories/chatbotSettingsRepository');
const { createPublishedFaqSource } = require('../src/modules/chatbot/repositories/publishedFaqSource');
const { createChatbotRouter, publicSettings } = require('../src/modules/chatbot/routes/chatbotRoutes');

const enabledSettings = Object.freeze({ ...DEFAULTS, enabled: true });
const createHarness = ({ settings = enabledSettings, exact = [], search = [], faqSource = null,
  provider = { generateAnswer: async () => ({ answer: 'Grounded answer.' }) }, allowLiveInference = true,
  limiter = null } = {}) => {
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
    allowLiveInference, rateLimiter: limiter }), knowledgeRepository };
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

test('authenticated customer retrieval allows both server-selected levels', async () => {
  let received;
  const harness = createHarness();
  harness.knowledgeRepository.getExactMatches = async (args) => { received = args; return []; };
  const result = await harness.service.answerQuestion({ question: 'General question', customerId: 'verified-id' });
  assert.deepEqual(received.accessLevels, ['PUBLIC', 'AUTHENTICATED_CUSTOMER']);
  assert.equal(result.outcome, 'insufficient_knowledge');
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
  const harness = createHarness({ search: [{ question: 'Booking help', answer: 'Use the booking page.', rank: 0.2, access_level: 'PUBLIC' }],
    provider: { generateAnswer: async (input) => { received = input; return { answer: 'Use the booking page.' }; } } });
  const result = await harness.service.answerQuestion({ question: 'How to book?' });
  assert.equal(result.answer, 'Use the booking page.');
  assert.deepEqual(received.authorizedKnowledge, ['Question: Booking help\nAnswer: Use the booking page.']);
  assert.equal(Object.hasOwn(received, 'customerId'), false);
});

test('low relevance and conflicting near-ties fall back without Gemini', async () => {
  let called = false;
  const provider = { generateAnswer: async () => { called = true; return { answer: 'x' }; } };
  const low = createHarness({ search: [{ question: 'A', answer: 'A', rank: 0.01, access_level: 'PUBLIC' }], provider });
  assert.equal((await low.service.answerQuestion({ question: 'unknown' })).outcome, 'insufficient_knowledge');
  const tied = createHarness({ search: [
    { id: '1', question: 'A', answer: 'First', rank: 0.2, access_level: 'PUBLIC' },
    { id: '2', question: 'B', answer: 'Second', rank: 0.205, access_level: 'PUBLIC' },
  ], provider });
  assert.equal((await tied.service.answerQuestion({ question: 'ambiguous' })).outcome, 'conflicting_knowledge');
  assert.equal(called, false);
});

test('provider stays disabled by default despite retrieved knowledge', async () => {
  let called = false;
  const harness = createHarness({ allowLiveInference: false,
    search: [{ question: 'How', answer: 'Evidence.', rank: 0.3, access_level: 'PUBLIC' }],
    provider: { generateAnswer: async () => { called = true; return { answer: 'Answer.' }; } } });
  assert.equal((await harness.service.answerQuestion({ question: 'How?' })).outcome, 'provider_unavailable');
  assert.equal(called, false);
});

test('module composition keeps customer inference disabled until an explicit approval switch is supplied', async () => {
  const { createChatbotModule } = require('../src/modules/chatbot');
  const fakeDb = { query: async (sql) => {
    if (sql.includes('FROM public.chatbot_settings')) return { rows: [{ enabled: true,
      welcome_message: 'Welcome', suggested_questions: [], fallback_message: 'Fallback',
      sign_in_guidance: 'Sign in', support_contact: {} }] };
    if (sql.includes('lower(btrim(e.published_question))')) return { rows: [] };
    return { rows: [{ question: 'Evidence', answer: 'Approved evidence.', rank: 0.3,
      access_level: 'PUBLIC', id: 'entry-1' }] };
  } };
  let providerCalls = 0;
  const module = createChatbotModule({ db: fakeDb, authenticateCustomer: (_req, _res, next) => next(), provider: { generateAnswer: async () => {
    providerCalls += 1; return { answer: 'Generated.' };
  } } });
  const result = await module.service.answerQuestion({ question: 'Ask about evidence.' });
  assert.equal(result.outcome, 'provider_unavailable');
  assert.equal(providerCalls, 0);
});

test('guest restricted topic returns sign-in guidance without retrieval', async () => {
  let queried = false;
  const harness = createHarness();
  harness.knowledgeRepository.getExactMatches = async () => { queried = true; return []; };
  const result = await harness.service.answerQuestion({ question: 'How do refunds work?' });
  assert.equal(result.outcome, 'sign_in_required');
  assert.equal(queried, false);
});

test('sensitive content in question or knowledge never reaches provider', async () => {
  let called = false;
  const harness = createHarness({
    search: [{ question: 'Account help', answer: 'Send your password to support.', rank: 0.2, access_level: 'PUBLIC' }],
    provider: { generateAnswer: async () => { called = true; return { answer: 'Unsafe' }; } },
  });
  assert.equal((await harness.service.answerQuestion({ question: 'My email is test@example.com' })).outcome, 'safe_fallback');
  assert.equal((await harness.service.answerQuestion({ question: 'How do I get help?' })).outcome, 'safe_fallback');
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
  const failed = createHarness({ search: [{ question: 'Q', answer: 'Evidence', rank: 0.3, access_level: 'PUBLIC' }],
    provider: { generateAnswer: async () => { throw new Error('sensitive provider body'); } } });
  await assert.rejects(failed.service.answerQuestion({ question: 'Q?' }), (error) =>
    error.code === 'CHATBOT_PROVIDER_UNAVAILABLE' && !error.message.includes('sensitive'));
  for (const answer of ['<script>alert(1)</script>', 'x'.repeat(801)]) {
    const harness = createHarness({ search: [{ question: 'Q', answer: 'Evidence', rank: 0.3, access_level: 'PUBLIC' }],
      provider: { generateAnswer: async () => ({ answer }) } });
    assert.equal((await harness.service.answerQuestion({ question: 'Q?' })).outcome, 'safe_fallback');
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
  assert.match(calls[1][0], /plainto_tsquery\('english'::regconfig/);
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
  assert.match(calls[1][0], /approved_draft_version = draft_version/);
  assert.match(calls[2][0], /to_tsvector\('english'::regconfig, e\.published_search_text\)/);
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
  app.use('/api/chatbot', createChatbotRouter({ service, customerAuth: (_req, _res, next) => next() }));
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
  app.use('/api/chatbot', createChatbotRouter({ service, customerAuth: (_req, res) => {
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
  app.use('/api/chatbot', createChatbotRouter({ service,
    customerAuth: (req, _res, next) => { req.user = { id: 'verified-customer' }; next(); } }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/chatbot/messages`;
  const headers = { authorization: 'Bearer opaque', 'content-type': 'application/json' };
  const forged = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ question: 'Hello', customerId: 'fake' }) });
  assert.equal(forged.status, 400);
  assert.equal(calls.length, 0);
  const accepted = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ question: 'Hello', history: [] }) });
  assert.equal(accepted.status, 200);
  assert.equal(calls[0].customerId, 'verified-customer');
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
