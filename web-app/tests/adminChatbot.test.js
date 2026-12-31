import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createChatbotAdminApi, mapExternalAiAuthorization } from '../src/admin/features/chatbot/services/chatbotAdminApi.js';
import { loadChatbotManagementSections } from '../src/admin/features/chatbot/viewmodels/useChatbotManagement.js';

const ok = (data, status = 200) => ({ status, data: { success: true, data } });

test('Admin chatbot API uses authenticated relative routes and unwraps management envelopes', async () => {
  const calls = [];
  const api = createChatbotAdminApi(async (request) => {
    calls.push(request);
    if (request.path === '/chatbot/settings') return ok({ enabled: false, display_name: 'FitPod Help', launcher_text: 'Need help?', subtitle: 'Friendly support', welcome_message: 'Synthetic', suggested_questions: [], fallback_message: 'Fallback', sign_in_guidance: 'Sign in', support_contact: {}, row_version: 1 });
    return ok({ id: 'synthetic-id', row_version: 2 });
  });
  const settings = await api.getSettings();
  assert.equal(settings.enabled, false);
  assert.equal(settings.rowVersion, 1);
  assert.deepEqual([settings.displayName, settings.launcherText, settings.subtitle], ['FitPod Help', 'Need help?', 'Friendly support']);
  await api.updateSettings({ expectedVersion: settings.rowVersion, enabled: false,
    displayName: settings.displayName, launcherText: settings.launcherText, subtitle: settings.subtitle });
  await api.createCategory({ categoryKey: 'synthetic', displayName: 'Synthetic' });
  await api.approveKnowledge('synthetic-id', 2);
  await api.publishKnowledge('synthetic-id', 3);
  await api.testQuestion({ question: 'Synthetic question?', accessLevel: 'GUEST', testMode: 'knowledge_access' });
  assert.deepEqual(calls.map((call) => call.path), ['/chatbot/settings', '/chatbot/settings', '/chatbot/categories', '/chatbot/knowledge/synthetic-id/approve', '/chatbot/knowledge/synthetic-id/publish', '/chatbot/test']);
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual([calls[1].data.displayName, calls[1].data.launcherText, calls[1].data.subtitle], ['FitPod Help', 'Need help?', 'Friendly support']);
  assert.equal(calls[3].data.expectedVersion, 2);
  assert.deepEqual(calls.at(-1).data, { question: 'Synthetic question?', accessLevel: 'GUEST', testMode: 'knowledge_access' });
});

test('Admin Test Chatbot exposes policy and live modes with execution-derived diagnostics', () => {
  const page = readFileSync(new URL('../src/admin/features/chatbot/views/ChatbotManagementPage.jsx', import.meta.url), 'utf8');
  assert.match(page, /Knowledge &amp; Access Test · no Gemini/);
  assert.match(page, /Live AI Test · Gemini when eligible/);
  assert.match(page, /Simulated access/);
  assert.match(page, /Gemini invoked/);
  assert.match(page, /Provider succeeded/);
  assert.match(page, /Authorized knowledge entries used/);
  assert.match(page, /testResult\.responseSource/);
  assert.match(page, /testResult\.fallbackReason/);
  assert.doesNotMatch(page, /Gemini remains disabled until separate privacy\/provider authorization/);
});

test('Admin chatbot API reports stale-version conflicts with safe refresh guidance', async () => {
  const api = createChatbotAdminApi(async () => { throw { status: 409 }; });
  await assert.rejects(api.updateSettings({ expectedVersion: 1 }), /changed since it was loaded/i);
});

test('Admin chatbot API sends versioned explicit authorization and revocation contracts', async () => {
  const calls = [];
  const api = createChatbotAdminApi(async (request) => { calls.push(request); return ok({ row_version: 9 }); });
  await api.authorizeExternalAi('synthetic-id', 7);
  await api.revokeExternalAi('synthetic-id', 8);
  assert.deepEqual(calls.map(({ path, method, data }) => ({ path, method, data })), [
    { path: '/chatbot/knowledge/synthetic-id/external-ai/authorize', method: 'POST',
      data: { expectedVersion: 7, confirmedPublicNonConfidential: true } },
    { path: '/chatbot/knowledge/synthetic-id/external-ai/revoke', method: 'POST', data: { expectedVersion: 8 } },
  ]);
});

test('Admin chatbot external authorization mapping distinguishes exact-version approval and blocked eligibility', () => {
  assert.deepEqual(mapExternalAiAuthorization({ published_version: 3, external_ai_approved_version: null,
    external_ai_eligibility: 'eligible' }), { authorized: false, hasStoredAuthorization: false,
    approvedVersion: null, approvedBy: null, approvedAt: null, eligibility: 'eligible', canAuthorize: true });
  assert.equal(mapExternalAiAuthorization({ published_version: 3, external_ai_approved_version: 3,
    external_ai_approved_by: 'admin-id', external_ai_approved_at: '2026-12-26T00:00:00Z',
    external_ai_eligibility: 'eligible' }).authorized, true);
  const expired = mapExternalAiAuthorization({ published_version: 3, external_ai_approved_version: 3,
    external_ai_eligibility: 'expired' });
  assert.equal(expired.authorized, false);
  assert.equal(expired.canAuthorize, false);
  assert.equal(expired.hasStoredAuthorization, true);
});

test('Admin Knowledge Base presents explicit external AI authorization and revocation controls', () => {
  const source = readFileSync(new URL('../src/admin/features/chatbot/views/ChatbotManagementPage.jsx', import.meta.url), 'utf8');
  assert.match(source, /Authorize for Gemini AI/);
  assert.match(source, /Revoke authorization/);
  assert.match(source, /I confirm that this published knowledge contains only public, non-confidential information and is suitable for external AI processing\./);
  assert.match(source, /Publishing a new version or deactivating this entry clears authorization/);
});

test('Admin chatbot API supplies default branding for settings responses from older schemas', async () => {
  const api = createChatbotAdminApi(async () => ok({ enabled: false, welcome_message: 'Welcome', suggested_questions: [],
    fallback_message: 'Fallback', sign_in_guidance: 'Sign in', support_contact: {}, row_version: 1 }));
  const settings = await api.getSettings();
  assert.deepEqual([settings.displayName, settings.launcherText, settings.subtitle], ['FitPod Assistant', 'Ask FitPod', 'Your Virtual Assistant']);
});

test('Admin chatbot list maps default empty filters and successful empty response envelopes', async () => {
  const calls = [];
  const api = createChatbotAdminApi(async (request) => { calls.push(request); return ok([]); });
  assert.deepEqual(await api.listCategories(), []);
  assert.deepEqual(await api.listKnowledge({ search: '', categoryId: '', accessLevel: '', status: '', limit: 100 }), []);
  assert.deepEqual(calls[1].params, { search: '', categoryId: '', accessLevel: '', status: '', limit: 100 });
});

test('Admin chatbot sections load independently when an empty knowledge filter fails', async () => {
  const settings = { enabled: false, rowVersion: 1 };
  const categories = [];
  const calls = [];
  const sections = await loadChatbotManagementSections({
    getSettings: async () => settings,
    listCategories: async () => categories,
    listKnowledge: async (params) => { calls.push(params); throw new Error('Knowledge request failed.'); },
  }, { search: '', categoryId: '', accessLevel: '', status: '' });
  assert.deepEqual(sections.settings, { data: settings, loading: false, error: '' });
  assert.deepEqual(sections.categories, { data: categories, loading: false, error: '' });
  assert.equal(sections.knowledge.data, null);
  assert.equal(sections.knowledge.error, 'Knowledge request failed.');
  assert.equal(sections.knowledge.loading, false);
  assert.deepEqual(calls[0], { search: '', categoryId: '', accessLevel: '', status: '', limit: 100 });
});
