'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createAdminChatbotRouter } = require('../src/modules/chatbot/routes/adminChatbotRoutes');
const { createChatbotAdminService } = require('../src/modules/chatbot/services/chatbotAdminService');
const { createChatbotCategoryRepository } = require('../src/modules/chatbot/repositories/chatbotCategoryRepository');
const { createChatbotModule } = require('../src/modules/chatbot');

const actorId = '123e4567-e89b-42d3-a456-426614174000';
const categoryId = '123e4567-e89b-42d3-a456-426614174001';
const createSettings = () => ({ enabled: false, welcomeMessage: 'Synthetic welcome', suggestedQuestions: [],
  displayName: 'FitPod Assistant', launcherText: 'Ask FitPod', subtitle: 'Your Virtual Assistant',
  fallbackMessage: 'Synthetic fallback', signInGuidance: 'Synthetic sign in', supportContact: {} });
const sampleEntry = () => ({ categoryId, question: 'Synthetic question?', answer: 'Synthetic answer.', keywords: [], aliases: [],
  accessLevel: 'PUBLIC', sourceModule: 'M06', sourceReference: null, expiresAt: null, isActive: true });

test('Admin service initializes disabled, validates exact settings fields and uses server actor for optimistic updates', async () => {
  const calls = [];
  const settingsRepository = {
    getPublicSettings: async () => null,
    initializeSettings: async (input) => { calls.push(['initialize', input]); return { enabled: false, row_version: 1 }; },
    updateSettings: async (input) => { calls.push(['update', input]); return { enabled: input.settings.enabled, row_version: 2 }; },
  };
  const service = createChatbotAdminService({ settingsRepository, categoryRepository: {}, knowledgeRepository: {}, chatbotService: {} });
  assert.deepEqual(await service.getSettings(actorId), { enabled: false, row_version: 1 });
  assert.equal(calls[0][1].settings.enabled, false);
  assert.equal(calls[0][1].actorId, actorId);
  await service.updateSettings({ ...createSettings(), enabled: true, expectedVersion: 1 }, actorId);
  assert.equal(calls[1][1].expectedVersion, 1);
  assert.equal(calls[1][1].actorId, actorId);
  assert.equal(calls[1][1].settings.displayName, 'FitPod Assistant');
  await assert.rejects(service.updateSettings({ ...createSettings(), providerKey: 'synthetic', expectedVersion: 2 }, actorId), { code: 'CHATBOT_INVALID_INPUT' });
});

test('Admin branding fields trim plain text and reject empty, markup, and overlong values', async () => {
  const calls = [];
  const settingsRepository = { getPublicSettings: async () => ({ row_version: 1 }),
    updateSettings: async (input) => { calls.push(input); return { row_version: 2 }; } };
  const service = createChatbotAdminService({ settingsRepository, categoryRepository: {}, knowledgeRepository: {}, chatbotService: {} });
  await service.updateSettings({ ...createSettings(), displayName: '  FitPod Team  ', launcherText: '  Ask Us ', subtitle: '  Friendly help  ', expectedVersion: 1 }, actorId);
  assert.deepEqual([calls[0].settings.displayName, calls[0].settings.launcherText, calls[0].settings.subtitle], ['FitPod Team', 'Ask Us', 'Friendly help']);
  for (const [field, value] of [['displayName', ' '], ['displayName', '<b>FitPod</b>'], ['launcherText', 'x'.repeat(25)], ['subtitle', 'x'.repeat(81)], ['subtitle', 'line\nbreak']]) {
    await assert.rejects(service.updateSettings({ ...createSettings(), [field]: value, expectedVersion: 1 }, actorId), { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
  }
});

test('Admin knowledge service validates drafts and maps stale version updates to conflict', async () => {
  const calls = [];
  const categories = { getById: async (id) => id === categoryId ? { id, is_active: true } : null };
  const knowledge = {
    createDraft: async (input) => { calls.push(input); return { id: 'draft', row_version: 1 }; },
    updateDraft: async (input) => { calls.push(input); return null; },
  };
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: categories, knowledgeRepository: knowledge, chatbotService: {} });
  assert.deepEqual(await service.createKnowledge(sampleEntry(), actorId), { id: 'draft', row_version: 1 });
  assert.equal(calls[0].actorId, actorId);
  await assert.rejects(service.createKnowledge({ ...sampleEntry(), accessLevel: 'PRIVATE' }, actorId), { code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.updateKnowledge('123e4567-e89b-42d3-a456-426614174002', { ...sampleEntry(), expectedVersion: 1 }, actorId), { statusCode: 409, code: 'CHATBOT_STALE_VERSION' });
});

test('external AI authorization requires explicit confirmation, verified actor, and exact current row version', async () => {
  const calls = [];
  const knowledge = {
    authorizeExternalAi: async (input) => { calls.push(['authorize', input]); return { id: input.id,
      external_ai_approved_version: 4, external_ai_approved_by: input.actorId, row_version: 9 }; },
    revokeExternalAi: async (input) => { calls.push(['revoke', input]); return { id: input.id,
      external_ai_approved_version: null, row_version: 10 }; },
  };
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: {}, knowledgeRepository: knowledge, chatbotService: {} });
  const id = '123e4567-e89b-42d3-a456-426614174010';
  const authorized = await service.authorizeExternalAi(id, { expectedVersion: 8, confirmedPublicNonConfidential: true }, actorId);
  assert.equal(authorized.external_ai_approved_version, 4);
  assert.deepEqual(calls[0], ['authorize', { id, expectedVersion: 8, actorId }]);
  await service.revokeExternalAi(id, { expectedVersion: 9 }, actorId);
  assert.deepEqual(calls[1], ['revoke', { id, expectedVersion: 9, actorId }]);
  await assert.rejects(service.authorizeExternalAi(id, { expectedVersion: 10, confirmedPublicNonConfidential: false }, actorId),
    { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.authorizeExternalAi(id, { expectedVersion: 10, confirmedPublicNonConfidential: true, actorId }, actorId),
    { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.authorizeExternalAi(id, { expectedVersion: 10, confirmedPublicNonConfidential: true }, null),
    { statusCode: 401, code: 'CHATBOT_ADMIN_IDENTITY_REQUIRED' });
});

test('external AI authorization rejects ineligible and stale published records', async () => {
  const id = '123e4567-e89b-42d3-a456-426614174011';
  const ineligible = createChatbotAdminService({ settingsRepository: {}, categoryRepository: {}, chatbotService: {},
    knowledgeRepository: { authorizeExternalAi: async () => null,
      getById: async () => ({ id, row_version: 3, published_access_level: 'AUTHENTICATED_CUSTOMER' }) } });
  await assert.rejects(ineligible.authorizeExternalAi(id, { expectedVersion: 3, confirmedPublicNonConfidential: true }, actorId),
    { statusCode: 409, code: 'CHATBOT_EXTERNAL_AI_NOT_ELIGIBLE' });
  await assert.rejects(ineligible.authorizeExternalAi(id, { expectedVersion: 2, confirmedPublicNonConfidential: true }, actorId),
    { statusCode: 409, code: 'CHATBOT_STALE_VERSION' });
});

test('category deactivation revokes linked external AI approvals in the same SQL statement', async () => {
  let query;
  const repository = createChatbotCategoryRepository({ db: { query: async (...args) => {
    query = args; return { rows: [{ id: categoryId, is_active: false, row_version: 2 }] };
  } } });
  await repository.update({ id: categoryId, expectedVersion: 1, displayName: 'Synthetic', isActive: false, actorId });
  assert.match(query[0], /WITH updated_category AS/);
  assert.match(query[0], /external_ai_approved_version = NULL/);
  assert.match(query[0], /e\.published_category_id/);
  assert.match(query[0], /row_version = e\.row_version \+ 1/);
  assert.deepEqual(query[1], ['Synthetic', false, actorId, categoryId, 1]);
});

test('Admin external AI authorization routes require publish permission and preserve stale conflicts', async (t) => {
  const app = express();
  const calls = [];
  let canPublish = false;
  const service = {
    authorizeExternalAi: async (id, input, idFromSession) => { calls.push(['authorize', id, input, idFromSession]); return { row_version: 8 }; },
    revokeExternalAi: async (id, input, idFromSession) => { calls.push(['revoke', id, input, idFromSession]);
      throw Object.assign(new Error('stale'), { statusCode: 409, code: 'CHATBOT_STALE_VERSION' }); },
  };
  const requireAdmin = (req, res, next) => {
    if (req.get('authorization') !== 'Bearer synthetic-admin') return res.status(401).json({ success: false });
    req.user = { id: actorId, role: 'ADMIN' };
    req.adminPermissions = new Set(canPublish ? ['admin.chatbot.publish'] : ['admin.chatbot.update']);
    return next();
  };
  app.use('/admin/chatbot', createAdminChatbotRouter({ service, requireAdmin }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const root = `http://127.0.0.1:${server.address().port}/admin/chatbot/knowledge/${categoryId}/external-ai`;
  const body = { expectedVersion: 7, confirmedPublicNonConfidential: true, actorId: 'client-actor', authorized: true };
  assert.equal((await fetch(`${root}/authorize`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status, 401);
  const headers = { authorization: 'Bearer synthetic-admin', 'content-type': 'application/json' };
  assert.equal((await fetch(`${root}/authorize`, { method: 'POST', headers, body: JSON.stringify(body) })).status, 403);
  assert.equal(calls.length, 0);
  canPublish = true;
  const authorized = await fetch(`${root}/authorize`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal(authorized.status, 200);
  assert.deepEqual(calls[0], ['authorize', categoryId, body, actorId]);
  const stale = await fetch(`${root}/revoke`, { method: 'POST', headers, body: JSON.stringify({ expectedVersion: 7 }) });
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).message, /changed/i);
});

test('Admin knowledge list accepts empty optional filters and preserves validation for malformed filters', async () => {
  const calls = [];
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: { list: async () => [] },
    knowledgeRepository: { list: async (filters) => { calls.push(filters); return []; } }, chatbotService: {} });
  assert.deepEqual(await service.listCategories(), []);
  assert.deepEqual(await service.listKnowledge({ search: '', categoryId: '', accessLevel: '', status: '', limit: '100' }), []);
  assert.deepEqual(calls[0], { search: '', categoryId: null, accessLevel: null, publicationStatus: null, limit: 100, offset: 0 });
  assert.deepEqual(await service.listKnowledge({ search: '   ', categoryId: undefined, limit: '100' }), []);
  await assert.rejects(service.listKnowledge({ search: ['not', 'text'] }), { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.listKnowledge({ search: 'x'.repeat(161) }), { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
});

test('Admin test endpoint accepts only the approved synthetic case and derives authority from verified Admin identity', async () => {
  const calls = [];
  const syntheticQuestion = 'Does Demo Facility Alpha provide lockers?';
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: {}, knowledgeRepository: {},
    chatbotService: { answerQuestion: async () => ({ outcome: 'unused' }) }, syntheticTestQuestion: syntheticQuestion,
    adminSyntheticService: { answerAdminTest: async (input) => { calls.push(input); return { answer: 'Synthetic answer.', outcome: 'answered' }; } } });
  await service.testQuestion({ question: syntheticQuestion, history: [], accessLevel: 'AUTHENTICATED_CUSTOMER' }, actorId);
  assert.deepEqual(calls, [{ question: syntheticQuestion, accessLevel: 'GUEST', testMode: 'live_ai' }]);
  await assert.rejects(service.testQuestion({ question: 'arbitrary Admin prompt', history: [] }, actorId), { code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.testQuestion({ question: syntheticQuestion, history: [{ role: 'user', content: 'private' }] }, actorId), { code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.testQuestion({ question: syntheticQuestion, allowLiveInference: true }, actorId), { code: 'CHATBOT_INVALID_INPUT' });
  await assert.rejects(service.testQuestion({ question: syntheticQuestion }, null), { code: 'CHATBOT_ADMIN_IDENTITY_REQUIRED' });
});

test('Admin test modes use simulated access but reject client identity, history, and activation fields', async () => {
  const calls = [];
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: {}, knowledgeRepository: {},
    chatbotService: { answerAdminTest: async (input) => { calls.push(input); return { answer: 'Ready.', outcome: 'inference_ready' }; } },
    adminSyntheticService: {}, syntheticTestQuestion: 'Legacy synthetic question?' });
  const result = await service.testQuestion({ question: 'How do I book?', accessLevel: 'AUTHENTICATED_CUSTOMER',
    testMode: 'knowledge_access' }, actorId);
  assert.equal(result.outcome, 'inference_ready');
  assert.deepEqual(calls, [{ question: 'How do I book?', accessLevel: 'AUTHENTICATED_CUSTOMER', testMode: 'knowledge_access' }]);
  for (const invalid of [
    { question: 'How do I book?', accessLevel: 'GUEST', testMode: 'live_ai', customerId: actorId },
    { question: 'How do I book?', accessLevel: 'GUEST', testMode: 'live_ai', history: [] },
    { question: 'How do I book?', accessLevel: 'ADMIN', testMode: 'live_ai' },
    { question: 'How do I book?', accessLevel: 'GUEST', testMode: 'unknown' },
  ]) await assert.rejects(service.testQuestion(invalid, actorId), { code: 'CHATBOT_INVALID_INPUT' });
});

test('Admin synthetic live inference is independent from customer inference and development-only', async () => {
  const calls = [];
  const db = { query: async (sql) => {
    if (sql.includes('FROM public.chatbot_settings')) return { rows: [{ enabled: true, fallback_message: 'Safe fallback.' }] };
    if (sql.includes('lower(btrim(e.published_question))')) return { rows: [] };
    if (sql.includes('ts_rank_cd')) return { rows: [{ id: 'database-row', question: 'Locker information', answer: 'Database knowledge.', rank: 0.2, access_level: 'PUBLIC' }] };
    return { rows: [] };
  } };
  const provider = { generateAnswer: async (input) => { calls.push(input); return { answer: 'Demo Facility Alpha provides lockers for visitors.' }; } };
  const options = { db, provider, authenticateCustomer: (_req, _res, next) => next(),
    requireAdmin: (_req, _res, next) => next() };
  const defaults = createChatbotModule({ ...options, runtimeEnvironment: 'development' });
  const defaultResult = await defaults.adminService.testQuestion({ question: 'Does Demo Facility Alpha provide lockers?' }, actorId);
  assert.equal(defaultResult.outcome, 'provider_unavailable');
  await defaults.service.answerQuestion({ question: 'Where can I find visitor lockers?' });
  assert.equal(calls.length, 0);

  const module = createChatbotModule({ ...options, runtimeEnvironment: 'development',
    allowAdminSyntheticInference: true, allowCustomerLiveInference: false });
  const adminResult = await module.adminService.testQuestion({ question: 'Does Demo Facility Alpha provide lockers?' }, actorId);
  assert.equal(adminResult.outcome, 'answered');
  assert.deepEqual(calls, [{ question: 'Answer the public question about FitPod facilities using only the approved public knowledge supplied.', priorUserMessages: [],
    authorizedKnowledge: ['Question: Demo Facility Alpha visitor facilities\nAnswer: Demo Facility Alpha provides lockers for visitors.'] }]);

  await module.service.answerQuestion({ question: 'Where can I find visitor lockers?' });
  assert.equal(calls.length, 1);

  const productionModule = createChatbotModule({ ...options, runtimeEnvironment: 'production',
    allowAdminSyntheticInference: true, allowCustomerLiveInference: false });
  const productionResult = await productionModule.adminService.testQuestion({ question: 'Does Demo Facility Alpha provide lockers?' }, actorId);
  assert.equal(productionResult.outcome, 'provider_unavailable');
  assert.equal(calls.length, 1);
});

test('Admin published-knowledge inference gate is independent and development-only', async () => {
  const providerCalls = [];
  const row = { id: 'public-entry', version: 4, question: 'FitPod overview', answer: 'Public synthetic facts.', rank: 0.4,
    access_level: 'PUBLIC', is_active: true, category_active: true, approved_by: actorId,
    approved_at: '2026-12-01T00:00:00Z' };
  const db = { query: async (sql, params = []) => {
    if (sql.includes('FROM public.chatbot_settings')) return { rows: [{ enabled: true, fallback_message: 'Safe fallback.' }] };
    if (sql.includes('lower(btrim(e.published_question))')) return { rows: [] };
    if (sql.includes('ts_rank_cd')) return params[1]?.includes('PUBLIC') ? { rows: [row] } : { rows: [] };
    if (sql.includes('external_ai_approved_version')) return { rows: [{ id: row.id, version: row.version,
      access_level: 'PUBLIC', external_ai_approved_version: row.version }] };
    return { rows: [] };
  } };
  const options = { db, authenticateCustomer: (_req, _res, next) => next(),
    provider: { generateAnswer: async (input) => { providerCalls.push(input); return { answer: 'Public synthetic facts.' }; } } };
  const development = createChatbotModule({ ...options, runtimeEnvironment: 'development',
    allowAdminKnowledgeInference: true, allowAdminSyntheticInference: false, allowCustomerLiveInference: false });
  const response = await development.adminService.testQuestion({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'live_ai' }, actorId);
  assert.equal(response.responseSource, 'gemini');
  assert.equal(response.geminiInvoked, true);
  assert.equal(providerCalls.length, 1);
  assert.equal(providerCalls[0].authorizedKnowledge[0].includes('Public synthetic facts.'), true);
  assert.equal((await development.adminService.testQuestion({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'knowledge_access' }, actorId)).geminiInvoked, false);
  assert.equal(providerCalls.length, 1);
  assert.equal((await development.service.answerQuestion({ question: 'Can you explain FitPod?' })).outcome,
    'provider_unavailable');
  assert.equal(providerCalls.length, 1);

  const production = createChatbotModule({ ...options, runtimeEnvironment: 'production',
    allowAdminKnowledgeInference: true, allowAdminSyntheticInference: false, allowCustomerLiveInference: false });
  const blocked = await production.adminService.testQuestion({ question: 'Can you explain FitPod?',
    accessLevel: 'GUEST', testMode: 'live_ai' }, actorId);
  assert.equal(blocked.geminiInvoked, false);
  assert.equal(blocked.fallbackReason, 'admin_live_inference_disabled');
  assert.equal(providerCalls.length, 1);
});

test('Admin router requires verified Admin middleware before parsing and returns safe stale conflicts', async (t) => {
  const app = express();
  const calls = [];
  const service = {
    getSettings: async (id) => ({ enabled: false, row_version: 1, updatedBy: id }),
    updateSettings: async (_body, id) => { calls.push(id); throw Object.assign(new Error('stale'), { statusCode: 409, code: 'CHATBOT_STALE_VERSION' }); },
  };
  const requireAdmin = (req, res, next) => {
    if (req.get('authorization') !== 'Bearer synthetic-admin') return res.status(401).json({ success: false });
    req.user = { id: actorId, role: 'ADMIN' };
    req.adminPermissions = new Set(['admin.chatbot.read', 'admin.chatbot.update']);
    return next();
  };
  app.use('/admin/chatbot', createAdminChatbotRouter({ service, requireAdmin }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/admin/chatbot`;
  const unauth = await fetch(`${base}/settings`, { method: 'GET' });
  assert.equal(unauth.status, 401);
  const malformedUnauth = await fetch(`${base}/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(malformedUnauth.status, 401);
  const authorized = await fetch(`${base}/settings`, { headers: { authorization: 'Bearer synthetic-admin' } });
  assert.equal(authorized.status, 200);
  assert.equal((await authorized.json()).data.updatedBy, actorId);
  const stale = await fetch(`${base}/settings`, { method: 'PUT', headers: { authorization: 'Bearer synthetic-admin', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(stale.status, 409);
  assert.equal(calls[0], actorId);
  assert.match((await stale.json()).message, /changed/i);
});

test('Admin synthetic test route requires verified Admin identity and cannot use client actor or activation fields', async (t) => {
  const app = express();
  const calls = [];
  const service = {
    testQuestion: async (input, id) => {
      calls.push({ input, id });
      if (Object.keys(input).some((key) => !['question', 'history', 'accessLevel', 'testMode'].includes(key))) {
        throw Object.assign(new Error('invalid'), { statusCode: 400, code: 'CHATBOT_INVALID_INPUT' });
      }
      return { outcome: 'insufficient_knowledge' };
    },
  };
  const requireAdmin = (req, res, next) => {
    if (req.get('authorization') !== 'Bearer synthetic-admin') return res.status(401).json({ success: false });
    req.user = { id: actorId, role: 'ADMIN' };
    req.adminPermissions = new Set(['admin.chatbot.update']);
    return next();
  };
  app.use('/admin/chatbot', createAdminChatbotRouter({ service, requireAdmin }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/admin/chatbot/test`;
  const body = { question: 'Does Demo Facility Alpha provide lockers?', history: [], accessLevel: 'GUEST',
    actorId: 'client-controlled', allowLiveInference: true };
  const headers = { 'content-type': 'application/json' };
  const denied = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal(denied.status, 401);
  const authHeaders = { ...headers, authorization: 'Bearer synthetic-admin' };
  const clientFlags = await fetch(url, { method: 'POST', headers: authHeaders, body: JSON.stringify(body) });
  assert.equal(clientFlags.status, 400);
  const safeBody = { question: 'Does Demo Facility Alpha provide lockers?', accessLevel: 'GUEST', testMode: 'knowledge_access' };
  const allowed = await fetch(url, { method: 'POST', headers: authHeaders, body: JSON.stringify(safeBody) });
  assert.equal(allowed.status, 200);
  assert.equal(calls[0].id, actorId);
  assert.deepEqual(calls[1].id, actorId);
  assert.deepEqual(calls[1].input, safeBody);
});
