import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer, File } from 'node:buffer';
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
  const request = async (options) => {
    calls.push(options);
    if (options.path === '/website-contents') return envelope(fixtureList());
    if (options.method === 'PUT') return envelope(fixtureRecord('our-pod', { draft_content: options.data.content, version: options.data.expectedVersion + 1 }));
    if (options.method === 'POST') return envelope(fixtureRecord('our-pod', {
      version: options.data.expectedVersion + 1,
      published_content: createInitialContentForTarget('our-pod'),
      published_version: options.data.expectedVersion + 1,
      published_at: '2026-12-07T00:00:00.000Z',
    }));
    return envelope(fixtureRecord('our-pod'));
  };
  const api = createPageSettingsApi(request);
  const rows = await api.list();
  assert.equal(rows.length, 9);
  assert.equal(rows[0].published_content, null);
  assert.equal(rows[0].published_version, null);
  assert.equal(rows[0].published_at, null);
  await api.get('our-pod');
  const content = createInitialContentForTarget('our-pod');
  await api.saveDraft('our-pod', content, 4);
  await api.publish('our-pod', 5);
  assert.deepEqual(calls, [
    { path: '/website-contents', method: 'GET', data: undefined, signal: undefined },
    { path: '/website-contents/our-pod', method: 'GET', data: undefined, signal: undefined },
    { path: '/website-contents/our-pod/draft', method: 'PUT', data: { content, expectedVersion: 4 }, signal: undefined },
    { path: '/website-contents/our-pod/publish', method: 'POST', data: { expectedVersion: 5 }, signal: undefined },
  ]);
  await assert.rejects(createPageSettingsApi(async () => ({ data: { success: false, message: 'Not authorized.' } })).get('home'), /Not authorized/);
});

test('Page Settings image upload uses the authenticated raw binary route and captured target version', async () => {
  const calls = [];
  const request = async (options) => {
    calls.push(options);
    return envelope({ secureUrl: 'https://res.cloudinary.com/fitpod/image/upload/v1/asset.webp',
      format: 'webp', bytes: 4096, width: 1200, height: 800 });
  };
  const api = createPageSettingsApi(request);
  const file = new File([Buffer.from('small image fixture')], 'fitpod.webp', { type: 'image/webp' });
  const result = await api.uploadImage('our-pod', 'sections.stepInside.images[1].image', 12, file);
  assert.equal(result.secureUrl, 'https://res.cloudinary.com/fitpod/image/upload/v1/asset.webp');
  assert.deepEqual(calls[0], {
    path: '/website-contents/our-pod/images', method: 'POST', data: file, signal: undefined, timeout: 60_000,
    headers: { 'Content-Type': 'image/webp', 'X-Website-Content-Field': 'sections.stepInside.images[1].image',
      'X-Website-Content-Version': '12' },
  });
});

test('Page Settings image upload rejects invalid files, fields, versions, and untrusted response URLs', async () => {
  let calls = 0;
  const api = createPageSettingsApi(async () => {
    calls += 1;
    return envelope({ secureUrl: 'https://res.cloudinary.com.attacker.invalid/image/upload/id.webp',
      format: 'webp', bytes: 100, width: 1, height: 1 });
  });
  const file = new File([Buffer.from('fixture')], 'image.webp', { type: 'image/webp' });
  await assert.rejects(api.uploadImage('home', 'sections.hero.image', 1, file), /does not support image uploads/);
  await assert.rejects(api.uploadImage('home', 'sections.hero.backgroundImage', 0, file), /current database version/);
  await assert.rejects(api.uploadImage('home', 'sections.hero.backgroundImage', 1,
    new File([Buffer.from('fixture')], 'image.gif', { type: 'image/gif' })), /JPEG, PNG, or WebP/);
  await assert.rejects(api.uploadImage('home', 'sections.hero.backgroundImage', 1, file), /untrusted secure URL/);
  assert.equal(calls, 1);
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
  const missing = createPageSettingsWorkflow({ api: { list: async () => fixtureList().slice(1) }, available: true });
  assert.ok(await missing.load());
  assert.match(missing.snapshot().recordErrors.home, /did not return home/);
  assert.equal(Object.keys(missing.snapshot().records).length, 8);
});

test('outdated list responses cannot replace a newer authoritative load', async () => {
  let finishFirst;
  let calls = 0;
  const api = {
    list: () => {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => { finishFirst = resolve; });
      return Promise.resolve(fixtureList({ home: { version: 4 } }));
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  const oldRequest = workflow.load();
  const newRequest = workflow.load();
  await newRequest;
  finishFirst(fixtureList({ home: { version: 2 } }));
  await oldRequest;
  assert.equal(workflow.snapshot().records.home.version, 4);
});

test('missing, duplicated and invalid records are isolated and can be retried per target', async () => {
  const rows = fixtureList().filter(({ content_key }) => content_key !== 'faq');
  rows.push(fixtureRecord('about'));
  rows.find(({ content_key }) => content_key === 'contact').draft_content = {};
  const calls = [];
  const workflow = createPageSettingsWorkflow({ available: true, api: {
    list: async () => rows,
    get: async (key) => fixtureRecord(key, { version: 3 }),
    saveDraft: async (key, content, version) => {
      calls.push(key);
      return fixtureRecord(key, { draft_content: content, version: version + 1 });
    },
  } });
  await workflow.load();
  assert.deepEqual(Object.keys(workflow.snapshot().recordErrors).sort(), ['about', 'contact', 'faq']);
  await assert.rejects(workflow.saveDraft('faq', createInitialContentForTarget('faq'), 1), /Load the database version/);
  assert.equal((await workflow.saveDraft('home', createInitialContentForTarget('home'), 1)).version, 2);
  await workflow.refresh('faq');
  assert.equal(workflow.snapshot().recordErrors.faq, '');
  assert.equal((await workflow.saveDraft('faq', createInitialContentForTarget('faq'), 3)).version, 4);
  assert.deepEqual(calls, ['home', 'faq']);
});

test('deterministic field rejection stays editable and a network write requires a refresh', async () => {
  let attempt = 0;
  const draft = createInitialContentForTarget('home');
  const workflow = createPageSettingsWorkflow({ available: true, api: {
    list: async () => fixtureList(),
    get: async () => fixtureRecord('home'),
    saveDraft: async (_key, content, version) => {
      if (++attempt === 1) throw { status: 400, websiteContent: { errors: [{ field: 'sections.hero.eyebrow', message: 'Check this field.' }] } };
      if (attempt === 2) throw { kind: 'network' };
      return fixtureRecord('home', { version: version + 1, draft_content: content });
    },
  } });
  await workflow.load();
  await assert.rejects(workflow.saveDraft('home', draft, 1));
  assert.equal(workflow.snapshot().uncertainByTarget.home, false);
  assert.deepEqual(workflow.snapshot().fieldErrorsByTarget.home, { 'hero.eyebrow': 'Check this field.' });
  await assert.rejects(workflow.saveDraft('home', draft, 1));
  assert.equal(workflow.snapshot().uncertainByTarget.home, true);
  await assert.rejects(workflow.saveDraft('home', draft, 1), /Refresh and review/);
  assert.equal(attempt, 2);
  await workflow.refresh('home');
  assert.equal((await workflow.saveDraft('home', draft, 1)).version, 2);
});

test('a stale successful-looking reply cannot acknowledge a database write', async () => {
  const workflow = createPageSettingsWorkflow({ available: true, api: {
    list: async () => fixtureList(),
    saveDraft: async () => fixtureRecord('home'),
  } });
  await workflow.load();
  const content = createInitialContentForTarget('home');
  content.sections.hero.eyebrow = 'Unconfirmed editor text';
  await assert.rejects(workflow.saveDraft('home', content, 1), /did not confirm the submitted draft/);
  assert.equal(workflow.snapshot().uncertainByTarget.home, true);
  assert.equal(workflow.snapshot().records.home.version, 1);
  assert.equal(content.sections.hero.eyebrow, 'Unconfirmed editor text');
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
  const saved = await workflow.saveDraft('home', content, 1);
  assert.equal(calls[0].expectedVersion, 1);
  assert.equal(calls[0].submitted.sections.hero.headingLine1, 'My unsaved edit');
  assert.equal(saved.version, 2);
  assert.equal(workflow.snapshot().records.home.version, 2);
  assert.match(workflow.snapshot().successByTarget.home, /Database draft saved at version 2/);
  assert.equal(workflow.snapshot().savingByTarget.home, false);
});

test('failed save preserves the authoritative record and does not retry with another version', async () => {
  let calls = 0;
  const api = {
    list: async () => fixtureList(),
    saveDraft: async () => { calls += 1; throw Object.assign(new Error('Conflict'), { status: 409, kind: 'failed' }); },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const content = createInitialContentForTarget('home');
  content.sections.hero.headingLine1 = 'Retain this unsaved text';
  await assert.rejects(workflow.saveDraft('home', content, 1));
  assert.equal(calls, 1);
  assert.equal(workflow.snapshot().records.home.version, 1);
  assert.equal(workflow.snapshot().records.home.draft_content.sections.hero.headingLine1, fixtureRecord('home').draft_content.sections.hero.headingLine1);
  assert.equal(content.sections.hero.headingLine1, 'Retain this unsaved text');
  assert.equal(workflow.snapshot().uncertainByTarget.home, false);
});

test('duplicate save submissions are locked synchronously while the first request is pending', async () => {
  let finishSave;
  let calls = 0;
  const api = {
    list: async () => fixtureList(),
    saveDraft: (key, content, expectedVersion) => {
      calls += 1;
      return new Promise((resolve) => { finishSave = () => resolve(fixtureRecord(key, { draft_content: content, version: expectedVersion + 1 })); });
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const first = workflow.saveDraft('home', createInitialContentForTarget('home'), 1);
  const duplicate = await workflow.saveDraft('home', createInitialContentForTarget('home'), 1);
  assert.equal(duplicate, null);
  assert.equal(calls, 1);
  finishSave();
  assert.equal((await first).version, 2);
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
  await assert.rejects(workflow.saveDraft('home', editorContent, 1));
  assert.equal(editorContent.sections.hero.headingLine1, 'Keep this local edit');
  assert.equal(workflow.snapshot().conflictByTarget.home, true);
  assert.match(workflow.snapshot().errorByTarget.home, /changed since it was loaded/);
  assert.equal(workflow.snapshot().successByTarget.home, '');
  const refreshed = await workflow.refresh('home');
  assert.equal(refreshed.version, 7);
  assert.equal(workflow.snapshot().conflictByTarget.home, false);
  assert.match(workflow.snapshot().successByTarget.home, /editor changes were kept/);
  assert.equal(editorContent.sections.hero.headingLine1, 'Keep this local edit');
  await assert.rejects(workflow.saveDraft('home', editorContent, 1), /review the database version/);
  await assert.rejects(workflow.saveDraft('home', editorContent), /review the database version/);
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
  const result = await workflow.publish('faq', 3);
  assert.deepEqual(calls, [{ key: 'faq', expectedVersion: 3 }]);
  assert.equal(result.published_version, 4);
  assert.match(workflow.snapshot().successByTarget.faq, /published at version 4/);
  assert.equal(workflow.snapshot().publishingByTarget.faq, false);
});

test('publication failures keep stored state, mark it uncertain, and require an explicit refresh', async () => {
  const api = {
    list: async () => fixtureList(),
    publish: async () => { throw Object.assign(new Error('network'), { kind: 'network' }); },
    get: async (key) => fixtureRecord(key, { version: 3 }),
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  await assert.rejects(workflow.publish('home', 1));
  assert.equal(workflow.snapshot().records.home.version, 1);
  assert.equal(workflow.snapshot().records.home.published_content, null);
  assert.equal(workflow.snapshot().uncertainByTarget.home, true);
  assert.match(workflow.snapshot().errorByTarget.home, /Could not reach/);
  const refreshed = await workflow.refresh('home');
  assert.equal(refreshed.version, 3);
  assert.equal(workflow.snapshot().uncertainByTarget.home, false);
});

test('duplicate publication submissions are locked while the first request is pending', async () => {
  let finishPublish;
  let calls = 0;
  const api = {
    list: async () => fixtureList(),
    publish: (key, expectedVersion) => {
      calls += 1;
      return new Promise((resolve) => { finishPublish = () => resolve(fixtureRecord(key, {
        version: expectedVersion + 1,
        published_content: createInitialContentForTarget(key),
        published_version: expectedVersion + 1,
        published_at: '2026-12-07T00:00:00.000Z',
      })); });
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const first = workflow.publish('home', 1);
  assert.equal(await workflow.publish('home', 1), null);
  assert.equal(calls, 1);
  finishPublish();
  assert.equal((await first).published_version, 2);
});

test('publication confirmation is bound to its captured version and cannot race a pending save', async () => {
  let finishSave;
  let publishCalls = 0;
  const api = {
    list: async () => fixtureList(),
    saveDraft: (key, content, expectedVersion) => new Promise((resolve) => {
      finishSave = () => resolve(fixtureRecord(key, { draft_content: content, version: expectedVersion + 1 }));
    }),
    publish: async (key, expectedVersion) => {
      publishCalls += 1;
      return fixtureRecord(key, {
        version: expectedVersion + 1,
        published_content: createInitialContentForTarget(key),
        published_version: expectedVersion + 1,
        published_at: '2026-12-07T00:00:00.000Z',
      });
    },
  };
  const workflow = createPageSettingsWorkflow({ api, available: true });
  await workflow.load();
  const save = workflow.saveDraft('home', createInitialContentForTarget('home'), 1);
  assert.equal(await workflow.publish('home', 1), null);
  assert.equal(publishCalls, 0);
  finishSave();
  await save;
  await assert.rejects(workflow.publish('home', 1), /changed after the publish confirmation opened/);
  assert.equal(publishCalls, 0);
  assert.equal((await workflow.publish('home', 2)).published_version, 3);
  assert.equal(publishCalls, 1);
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
  assert.match(page, /setPublishConfirmation\(\{ contentKey: selectedPageId, expectedVersion: serverRecord\?\.version \}\)/);
  assert.match(page, /publishDatabaseDraft\(publishConfirmation\)/);
  assert.match(page, /Publish now/);
  assert.match(page, /Review saved browser draft/);
  assert.match(page, /Retry database loading/);
  assert.match(page, /to the public website/);
  assert.match(page, /Save database draft/);
  assert.match(page, /ImageReferencePreview src=\{value\}/);
  assert.match(page, /Replace Image/);
  assert.match(page, /Reset to Default/);
  assert.match(page, /accept="image\/jpeg,image\/png,image\/webp/);
  assert.match(page, /Use completed upload/);
  assert.match(hook, /Saved as a local development draft\. This does not update Neon/);
  assert.match(hook, /workflow\.saveDraft/);
  assert.match(hook, /api\.uploadImage\(targetId, fieldPath, expectedVersion, file\)/);
  assert.match(hook, /imageUploadGuard\.isCurrent\(ticket\)/);
  assert.match(hook, /Wait for this image upload to finish before saving/);
  assert.doesNotMatch(hook, /setSuccessByTarget\(.*Database draft saved/s);
});
