import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPageSettingsApi } from '../src/admin/features/page-settings/services/pageSettingsApiService.js';
import { contentTargetDefinitions, createInitialContentForTarget } from '../src/admin/features/page-settings/models/pageSettingsModel.js';
import { createPageSettingsWorkflow, pageSettingsUnavailableMessage } from '../src/admin/features/page-settings/viewmodels/pageSettingsWorkflow.js';

const fixtureRecord = (contentKey, overrides = {}) => ({
  id: `id-${contentKey}`,
  content_key: contentKey,
  draft_content: createInitialContentForTarget(contentKey),
  published_content: null,
  version: 1,
  published_version: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  published_at: null,
  ...overrides,
});

const envelope = (data) => ({ data: { success: true, message: 'ok', data } });
const fixtureList = (overrides = {}) => contentTargetDefinitions.map(({ id }) => fixtureRecord(id, overrides[id] || {}));

test('Page Settings API constructs shared-client relative requests and unwraps backend envelopes', async () => {
  const calls = [];
  const client = {
    get: async (...args) => { calls.push(['get', ...args]); return envelope(args[0].endsWith('/website-contents') ? [] : fixtureRecord('our-pod')); },
    put: async (...args) => { calls.push(['put', ...args]); return envelope(fixtureRecord('our-pod')); },
    post: async (...args) => { calls.push(['post', ...args]); return envelope(fixtureRecord('our-pod')); },
  };
  const api = createPageSettingsApi(client);
  assert.deepEqual(await api.list(), []);
  await api.get('our-pod');
  const content = createInitialContentForTarget('our-pod');
  await api.saveDraft('our-pod', content, 4);
  await api.publish('our-pod', 5);
  assert.deepEqual(calls, [
    ['get', '/admin/website-contents'],
    ['get', '/admin/website-contents/our-pod'],
    ['put', '/admin/website-contents/our-pod/draft', { content, expectedVersion: 4 }],
    ['post', '/admin/website-contents/our-pod/publish', { expectedVersion: 5 }],
  ]);
  await assert.rejects(createPageSettingsApi({ get: async () => ({ data: { success: false, message: 'Not authorized.' } }) }).get('home'), /Not authorized/);
});

test('workflow exposes loading and server records while validating the complete nine-target response', async () => {
  let finish;
  const api = { list: () => new Promise((resolve) => { finish = resolve; }) };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  const pending = workflow.load();
  assert.equal(workflow.snapshot().loading, true);
  assert.equal(workflow.snapshot().connection, 'loading');
  finish(contentTargetDefinitions.map(({ id }) => fixtureRecord(id)));
  const records = await pending;
  assert.equal(workflow.snapshot().connection, 'available');
  assert.equal(Object.keys(records).length, 9);
  assert.equal(workflow.snapshot().records.home.version, 1);
  const failed = createPageSettingsWorkflow({ api: { list: async () => { throw new Error('Admin route unavailable'); } }, available: true });
  assert.equal(await failed.load(), null);
  assert.equal(failed.snapshot().connection, 'error');
  assert.match(failed.snapshot().loadError, /Admin route unavailable/);
});

test('draft save sends current server version and advances the server baseline only after success', async () => {
  const content = createInitialContentForTarget('home');
  content.sections.hero.headingLine1 = 'My unsaved edit';
  const calls = [];
  const api = {
    list: async () => fixtureList(),
    saveDraft: async (key, submitted, expectedVersion) => {
      calls.push({ key, submitted, expectedVersion });
      return fixtureRecord(key, { draft_content: submitted, version: expectedVersion + 1 });
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const saved = await workflow.saveDraft('home', content);
  assert.equal(calls[0].expectedVersion, 1);
  assert.equal(calls[0].submitted.sections.hero.headingLine1, 'My unsaved edit');
  assert.equal(saved.version, 2);
  assert.equal(workflow.snapshot().records.home.version, 2);
  assert.match(workflow.snapshot().successByTarget.home, /Database draft saved at version 2/);
  assert.equal(workflow.snapshot().savingByTarget.home, false);
});

test('409 conflict retains editor draft, reports conflict, and refreshes version without replacing edits', async () => {
  const editorContent = createInitialContentForTarget('home');
  editorContent.sections.hero.headingLine1 = 'Keep this local edit';
  const api = {
    list: async () => fixtureList(),
    saveDraft: async () => { throw { response: { status: 409, data: { message: 'Version conflict.' } } }; },
    get: async () => fixtureRecord('home', { version: 7 }),
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  await assert.rejects(workflow.saveDraft('home', editorContent));
  assert.equal(editorContent.sections.hero.headingLine1, 'Keep this local edit');
  assert.equal(workflow.snapshot().conflictByTarget.home, true);
  assert.match(workflow.snapshot().errorByTarget.home, /changed elsewhere/);
  assert.equal(workflow.snapshot().successByTarget.home, '');
  const refreshed = await workflow.refresh('home');
  assert.equal(refreshed.version, 7);
  assert.equal(workflow.snapshot().conflictByTarget.home, false);
  assert.match(workflow.snapshot().successByTarget.home, /editor changes were kept/);
  assert.equal(editorContent.sections.hero.headingLine1, 'Keep this local edit');
});

test('publish uses current expectedVersion and records explicit publication result', async () => {
  const calls = [];
  const api = {
    list: async () => fixtureList({ faq: { version: 3 } }),
    publish: async (key, expectedVersion) => {
      calls.push({ key, expectedVersion });
      return fixtureRecord(key, {
      version: expectedVersion + 1,
      published_version: expectedVersion + 1,
      published_content: createInitialContentForTarget(key),
      published_at: '2026-12-07T00:00:00.000Z',
      });
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const result = await workflow.publish('faq');
  assert.deepEqual(calls, [{ key: 'faq', expectedVersion: 3 }]);
  assert.equal(result.published_version, 4);
  assert.match(workflow.snapshot().successByTarget.faq, /published at version 4/);
  assert.equal(workflow.snapshot().publishingByTarget.faq, false);
});

test('unavailable Admin API makes no requests and keeps mutation unavailable', async () => {
  let calls = 0;
  const api = { list: async () => { calls += 1; }, saveDraft: async () => { calls += 1; } };
  const workflow = createPageSettingsWorkflow({ api, available: false });
  assert.equal(workflow.snapshot().connection, 'unavailable');
  assert.equal(workflow.snapshot().loadError, pageSettingsUnavailableMessage);
  assert.equal(await workflow.load(), null);
  await assert.rejects(workflow.saveDraft('home', createInitialContentForTarget('home')), /unavailable/);
  assert.equal(calls, 0);
});

test('UI requires explicit publish confirmation and keeps browser draft actions separate from database success', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const page = fs.readFileSync(path.resolve(here, '../src/admin/features/page-settings/views/pages/PageSettingsPage.jsx'), 'utf8');
  const hook = fs.readFileSync(path.resolve(here, '../src/admin/features/page-settings/viewmodels/usePageSettings.js'), 'utf8');
  assert.match(page, /onClick=\{\(\) => setConfirmation\('publish'\)\}/);
  assert.match(page, /Publish now/);
  assert.match(page, /not been uploaded/);
  assert.match(page, /Save database draft/);
  assert.match(hook, /Saved as a local development draft\. This does not update Neon/);
  assert.match(hook, /workflow\.saveDraft/);
  assert.doesNotMatch(hook, /setSuccessByTarget\(.*Database draft saved/s);
});
