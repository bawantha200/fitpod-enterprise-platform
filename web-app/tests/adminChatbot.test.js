import test from 'node:test';
import assert from 'node:assert/strict';
import { createChatbotAdminApi } from '../src/admin/features/chatbot/services/chatbotAdminApi.js';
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
  await api.testQuestion({ question: 'Synthetic question?', accessLevel: 'GUEST' });
  assert.deepEqual(calls.map((call) => call.path), ['/chatbot/settings', '/chatbot/settings', '/chatbot/categories', '/chatbot/knowledge/synthetic-id/approve', '/chatbot/knowledge/synthetic-id/publish', '/chatbot/test']);
  assert.equal(calls[1].method, 'PUT');
  assert.deepEqual([calls[1].data.displayName, calls[1].data.launcherText, calls[1].data.subtitle], ['FitPod Help', 'Need help?', 'Friendly support']);
  assert.equal(calls[3].data.expectedVersion, 2);
});

test('Admin chatbot API reports stale-version conflicts with safe refresh guidance', async () => {
  const api = createChatbotAdminApi(async () => { throw { status: 409 }; });
  await assert.rejects(api.updateSettings({ expectedVersion: 1 }), /changed since it was loaded/i);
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
