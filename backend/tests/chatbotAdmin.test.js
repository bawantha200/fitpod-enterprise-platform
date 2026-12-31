'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createAdminChatbotRouter } = require('../src/modules/chatbot/routes/adminChatbotRoutes');
const { createChatbotAdminService } = require('../src/modules/chatbot/services/chatbotAdminService');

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

test('Admin test endpoint delegates to the same chatbot policy with an explicit simulated access level', async () => {
  const calls = [];
  const service = createChatbotAdminService({ settingsRepository: {}, categoryRepository: {}, knowledgeRepository: {},
    chatbotService: { answerQuestion: async (input) => { calls.push(input); return { answer: 'Synthetic safe fallback.', outcome: 'insufficient_knowledge' }; } } });
  await service.testQuestion({ question: 'Synthetic guest question?', history: [], accessLevel: 'GUEST' });
  await service.testQuestion({ question: 'Synthetic customer question?', history: [], accessLevel: 'AUTHENTICATED_CUSTOMER' });
  assert.equal(calls[0].customerId, null);
  assert.equal(calls[1].customerId, 'admin-simulated-customer');
  await assert.rejects(service.testQuestion({ question: 'x', accessLevel: 'ADMIN' }), { code: 'CHATBOT_INVALID_INPUT' });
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
