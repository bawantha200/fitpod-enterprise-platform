const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');
const {
  CONTENT_KEYS,
  defaultContentByKey,
  getDefaultContent,
} = require('../src/modules/website-content/content/websiteContentContracts');
const {
  MAX_CONTENT_BYTES,
  validateContent,
  validateContentKey,
  validateDraftRequest,
  validateExpectedVersion,
  validatePublishRequest,
} = require('../src/modules/website-content/validators/websiteContentValidators');
const { createWebsiteContentRepository } = require('../src/modules/website-content/repositories/websiteContentRepository');
const { createWebsiteContentService } = require('../src/modules/website-content/services/websiteContentService');
const { createAdminWebsiteContentRouter } = require('../src/modules/website-content/routes/adminWebsiteContentRoutes');
const { createPublicWebsiteContentRouter } = require('../src/modules/website-content/routes/publicWebsiteContentRoutes');
const { createWebsiteContentController } = require('../src/modules/website-content/controllers/websiteContentController');
const websiteContentModule = require('../src/modules/website-content');
const { requireAdminAuth } = require('../src/modules/staff');
const { CONFIRMATION, PRODUCTION_CONFIRMATION, TARGET_KEYS, runInitializer } = require('../scripts/initializeWebsiteContents');

test('backend content contracts include nine targets, exclude Wallet, and exactly match frontend defaults', async () => {
  const frontendPath = path.resolve(__dirname, '../../web-app/src/admin/features/page-settings/models/pageSettingsModel.js');
  const frontend = await import(pathToFileURL(frontendPath).href);
  const frontendDefaults = Object.fromEntries(frontend.contentTargetDefinitions.map(({ id, createInitialContent }) => [id, createInitialContent()]));
  assert.deepEqual(CONTENT_KEYS, ['home', 'shared-footer', 'shared-header', 'about', 'our-pod', 'services', 'cafe', 'faq', 'contact']);
  assert.deepEqual(defaultContentByKey, frontendDefaults);
  assert.equal(Object.hasOwn(defaultContentByKey, 'wallet'), false);
  assert.equal(Object.keys(defaultContentByKey.faq.sections.questions.items).length, 8);
  assert.equal(defaultContentByKey.cafe.sections.menuIntroduction.products, undefined);
});

test('all source defaults pass strict backend validation and factories return independent values', () => {
  for (const contentKey of CONTENT_KEYS) {
    assert.deepEqual(validateContent(contentKey, getDefaultContent(contentKey)), [], contentKey);
  }
  const first = getDefaultContent('home');
  first.sections.hero.headingLine1 = 'Changed';
  assert.notEqual(getDefaultContent('home').sections.hero.headingLine1, 'Changed');
  assert.deepEqual(validateContentKey('wallet').map(({ field }) => field), ['contentKey']);
});

test('strict content validation rejects unknown structure, invalid images, protected values, and non-approved icons', () => {
  const cases = [
    ['home', (content) => { content.unexpected = true; }, ''],
    ['home', (content) => { content.sections.hero.backgroundImage = 'javascript:alert(1)'; }, ''],
    ['home', (content) => { content.sections.features.cards[0].icon = 'SomeComponent'; }, ''],
    ['home', (content) => { content.pageId = 'about'; }, ''],
    ['our-pod', (content) => { content.sections.stepInside.images.reverse(); }, ''],
    ['faq', (content) => { content.sections.questions.items[0].categoryId = 'wallet'; }, ''],
    ['contact', (content) => { content.sections.contactDetails.phoneValue = '+1 555 0100'; }, ''],
    ['cafe', (content) => { content.sections.menuIntroduction.products = [{ name: 'Product', price: 1 }]; }, ''],
  ];
  for (const [contentKey, mutate] of cases) {
    const content = getDefaultContent(contentKey);
    mutate(content);
    assert.ok(validateContent(contentKey, content).length, `${contentKey} invalid payload should fail`);
  }
  for (const reference of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '//cdn.example.test/logo.png', '/\\server/share.png']) {
    const content = getDefaultContent('shared-header');
    content.sections.brand.logoReference = reference;
    assert.ok(validateContent('shared-header', content).length, `${reference} should fail`);
  }
  assert.ok(validateContent('shared-header', { ...getDefaultContent('shared-header'), sections: { ...getDefaultContent('shared-header').sections, extra: true } }).length);
});

test('request validators require exact bodies and a positive safe integer expectedVersion', () => {
  assert.deepEqual(validateExpectedVersion(1), []);
  for (const value of [0, -1, 1.2, '1', Number.MAX_SAFE_INTEGER + 1]) assert.ok(validateExpectedVersion(value).length);
  assert.deepEqual(validateDraftRequest({ expectedVersion: 2, content: getDefaultContent('home') }, 'home'), []);
  assert.ok(validateDraftRequest({ expectedVersion: 2, content: getDefaultContent('home'), admin: true }, 'home').length);
  assert.ok(validatePublishRequest({ expectedVersion: 2, content: {} }).length);
  assert.deepEqual(validatePublishRequest({ expectedVersion: 2 }), []);
  assert.ok(MAX_CONTENT_BYTES <= 256 * 1024);
});

test('repository uses parameterized SQL and public queries never select draft content', async () => {
  const calls = [];
  const repo = createWebsiteContentRepository({
    query: async (sql, values) => {
      calls.push({ sql, values });
      return { rows: [{ content_key: 'home', version: 2 }] };
    },
  });
  await repo.listAdminContent();
  await repo.getAdminContent('home');
  await repo.saveDraft('home', getDefaultContent('home'), 1);
  await repo.publishDraft('home', 2);
  await repo.listPublishedContent();
  await repo.getPublishedContent('home');
  assert.match(calls[0].sql, /SELECT id, content_key, draft_content, published_content/);
  assert.deepEqual(calls[1].values, ['home']);
  assert.match(calls[2].sql, /version = version \+ 1/);
  assert.match(calls[2].sql, /WHERE content_key = \$2 AND version = \$3/);
  assert.deepEqual(calls[2].values.slice(1), ['home', 1]);
  assert.match(calls[3].sql, /published_content = draft_content/);
  assert.match(calls[3].sql, /published_version = version \+ 1/);
  for (const call of calls.slice(4)) {
    assert.doesNotMatch(call.sql, /draft_content/i);
    assert.match(call.sql, /published_content IS NOT NULL/);
  }
  assert.doesNotMatch(calls[2].sql, /${/);
});

test('initializer repository inserts with conflict-do-nothing in one transaction and reports skips', async () => {
  const calls = [];
  let releases = 0;
  const client = {
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('INSERT INTO website_contents')) {
        return { rows: values[0] === 'home' ? [{ content_key: 'home' }] : [] };
      }
      return { rows: [] };
    },
    release: () => { releases += 1; },
  };
  const repo = createWebsiteContentRepository({ connect: async () => client });
  const result = await repo.initializeContentTargets([
    { contentKey: 'home', content: getDefaultContent('home') },
    { contentKey: 'about', content: getDefaultContent('about') },
  ]);
  assert.deepEqual(result, { inserted: ['home'], skipped: ['about'] });
  assert.equal(calls[0].sql, 'BEGIN');
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.equal(releases, 1);
  const inserts = calls.filter(({ sql }) => sql.includes('INSERT INTO website_contents'));
  assert.equal(inserts.length, 2);
  assert.ok(inserts.every(({ sql }) => /ON CONFLICT \(content_key\) DO NOTHING/.test(sql)));
  assert.deepEqual(inserts[0].values, ['home', JSON.stringify(getDefaultContent('home'))]);
});

test('service validates before saving, preserves conflict state, and revalidates drafts before atomic publication', async () => {
  const initial = { content_key: 'home', draft_content: getDefaultContent('home'), published_content: null, version: 1 };
  const calls = [];
  const service = createWebsiteContentService({
    listAdminContent: async () => [initial],
    getAdminContent: async () => initial,
    saveDraft: async (key, content, expectedVersion) => ({ ...initial, draft_content: content, version: expectedVersion + 1 }),
    publishDraft: async (key, expectedVersion) => ({ ...initial, published_content: initial.draft_content, published_version: expectedVersion + 1, version: expectedVersion + 1 }),
    listPublishedContent: async () => [{ content_key: 'home', content: initial.draft_content, published_version: 2 }],
    getPublishedContent: async () => null,
    initializeContentTargets: async (targets) => { calls.push(targets); return { inserted: [], skipped: CONTENT_KEYS }; },
  });
  const changed = getDefaultContent('home');
  changed.sections.hero.headingLine1 = 'A new line';
  const saved = await service.saveDraft('home', changed, 1);
  assert.equal(saved.version, 2);
  await assert.rejects(service.saveDraft('home', { bad: true }, 1), { statusCode: 400 });
  const published = await service.publishDraft('home', 1);
  assert.equal(published.published_version, 2);
  assert.deepEqual(await service.listPublishedContent(), [{ content_key: 'home', content: initial.draft_content, published_version: 2 }]);
  await assert.rejects(service.getPublishedContent('home'), { statusCode: 404, code: 'PUBLISHED_CONTENT_NOT_FOUND' });
  await assert.rejects(service.getPublishedContent('wallet'), { statusCode: 404, code: 'PUBLISHED_CONTENT_NOT_FOUND' });
  assert.deepEqual(await service.initializeDefaults(), { inserted: [], skipped: CONTENT_KEYS });
  assert.equal(calls[0].length, 9);

  const conflict = createWebsiteContentService({
    saveDraft: async () => null,
    getAdminContent: async () => ({ version: 3 }),
  });
  await assert.rejects(conflict.saveDraft('home', getDefaultContent('home'), 2), (error) => error.statusCode === 409 && error.details.currentVersion === 3);
});

test('CMS controller preserves safe version-conflict metadata for clients', async () => {
  const controller = createWebsiteContentController({
    saveDraft: async () => { throw Object.assign(new Error('Content changed since it was loaded.'), { statusCode: 409, code: 'VERSION_CONFLICT', details: { currentVersion: 4 } }); },
  });
  let status;
  let payload;
  const response = {
    status(value) { status = value; return this; },
    json(value) { payload = value; return value; },
  };
  await controller.saveDraft({ params: { contentKey: 'home' }, body: { content: {}, expectedVersion: 3 } }, response, (error) => { throw error; });
  assert.equal(status, 409);
  assert.deepEqual(payload, {
    success: false,
    message: 'Content changed since it was loaded.',
    code: 'VERSION_CONFLICT',
    data: { currentVersion: 4 },
  });
});

test('website-content module exports its existing Admin router factory', () => {
  assert.equal(websiteContentModule.createAdminWebsiteContentRouter, createAdminWebsiteContentRouter);
  assert.equal(typeof websiteContentModule.publicWebsiteContentRouter?.get, 'function');
  assert.equal(typeof websiteContentModule.bannerRouter?.get, 'function');
});

test('Admin CMS routes apply the existing Admin middleware, serve existing operations, and fail closed without it', async () => {
  const calls = [];
  const handlers = Object.fromEntries(['listAdmin', 'getAdmin', 'saveDraft', 'publish'].map((name) => [name, (req, res) => {
    calls.push({ name, key: req.params.contentKey, body: req.body });
    return res.json({ success: true, data: { operation: name } });
  }]));
  const adminApp = express();
  adminApp.use(express.json());
  const signingKey = Buffer.from('website-content-isolated-test-signing-key-32-bytes', 'utf8');
  const adminUserId = 'c6d39dc6-49dc-4c69-820d-9c7e6bd4e1e6';
  adminApp.locals.staffAuthorization = {
    signingKey,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async (userId) => ({ id: userId, user_type: 'STAFF', role: 'ADMIN' }) },
  };
  adminApp.use('/api/admin/website-contents', createAdminWebsiteContentRouter({ requireAdmin: requireAdminAuth, handlers }));
  const closedApp = express();
  closedApp.use('/api/admin/website-contents', createAdminWebsiteContentRouter());
  const adminServer = await listen(adminApp);
  const closedServer = await listen(closedApp);
  const createToken = (claims, audience = 'fitpod-admin') => jwt.sign({
    userId: adminUserId, userType: 'STAFF', role: 'ADMIN', purpose: 'staff-access', ...claims,
  }, signingKey, { issuer: 'fitpod', audience, expiresIn: 300, jwtid: randomUUID() });
  const adminToken = createToken({});
  const customerToken = createToken({ userType: 'CUSTOMER', role: 'CUSTOMER' }, 'fitpod-customer');
  const staffToken = createToken({ role: 'CAFE_STAFF' });
  try {
    const anonymous = await fetch(`${adminServer.url}/api/admin/website-contents`);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.headers.get('cache-control'), 'no-store');
    for (const token of [customerToken, staffToken]) {
      const denied = await fetch(`${adminServer.url}/api/admin/website-contents`, { headers: { Authorization: `Bearer ${token}` } });
      assert.equal(denied.status, 401);
      assert.equal(denied.headers.get('cache-control'), 'no-store');
    }

    for (const token of [null, customerToken, staffToken]) {
      const headers = { 'content-type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const save = await fetch(`${adminServer.url}/api/admin/website-contents/faq/draft`, {
        method: 'PUT', headers, body: JSON.stringify({ content: getDefaultContent('faq'), expectedVersion: 1 }),
      });
      const publish = await fetch(`${adminServer.url}/api/admin/website-contents/faq/publish`, {
        method: 'POST', headers, body: JSON.stringify({ expectedVersion: 1 }),
      });
      assert.equal(save.status, 401);
      assert.equal(publish.status, 401);
    }
    assert.deepEqual(calls, []);

    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const list = await fetch(`${adminServer.url}/api/admin/website-contents`, { headers: adminHeaders });
    const get = await fetch(`${adminServer.url}/api/admin/website-contents/home`, { headers: adminHeaders });
    const save = await fetch(`${adminServer.url}/api/admin/website-contents/home/draft`, {
      method: 'PUT', headers: { ...adminHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ content: getDefaultContent('home'), expectedVersion: 1 }),
    });
    const publish = await fetch(`${adminServer.url}/api/admin/website-contents/home/publish`, {
      method: 'POST', headers: { ...adminHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: 2 }),
    });
    for (const response of [list, get, save, publish]) {
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal((await response.json()).success, true);
    }
    assert.deepEqual(calls.map(({ name }) => name), ['listAdmin', 'getAdmin', 'saveDraft', 'publish']);

    const closed = await fetch(`${closedServer.url}/api/admin/website-contents`);
    assert.equal(closed.status, 503);
    assert.equal(closed.headers.get('cache-control'), 'no-store');
  } finally {
    await close(adminServer.server);
    await close(closedServer.server);
  }
});

test('published-content router serves published-only data and the default Admin router fails closed', async () => {
  const publicApp = express();
  publicApp.use('/api/website-contents', createPublicWebsiteContentRouter({
    listPublic: (req, res) => res.json({ success: true, data: [{ content_key: 'home', content: getDefaultContent('home') }] }),
    getPublic: (req, res) => res.status(404).json({ success: false, message: 'Published website content not found.' }),
  }));
  const adminApp = express();
  adminApp.use('/api/admin/website-contents', createAdminWebsiteContentRouter());
  const publicServer = await listen(publicApp);
  const adminServer = await listen(adminApp);
  try {
    const listResponse = await fetch(`${publicServer.url}/api/website-contents`);
    const list = await listResponse.json();
    assert.equal(listResponse.status, 200);
    assert.equal(list.data[0].content_key, 'home');
    assert.equal(Object.hasOwn(list.data[0], 'draft_content'), false);
    const unpublishedResponse = await fetch(`${publicServer.url}/api/website-contents/about`);
    assert.equal(unpublishedResponse.status, 404);
    const adminResponse = await fetch(`${adminServer.url}/api/admin/website-contents`);
    assert.equal(adminResponse.status, 503);
  } finally {
    await close(publicServer.server);
    await close(adminServer.server);
  }
});

test('app mounts Admin CMS behind verified Admin auth and applies no-store before CMS parsing', async () => {
  const app = require('../src/app');
  const instance = await listen(app);
  const originalLog = console.log;
  const originalError = console.error;
  const logs = [];
  console.log = (...args) => logs.push(args.join(' '));
  console.error = () => {};
  try {
    const adminResponse = await fetch(`${instance.url}/api/admin/website-contents`);
    assert.notEqual(adminResponse.status, 404);
    assert.ok([401, 503].includes(adminResponse.status));
    assert.equal(adminResponse.headers.get('cache-control'), 'no-store');
    const bodyMarker = 'cms-body-secret-marker';
    const smallResponse = await fetch(`${instance.url}/api/admin/website-contents`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: bodyMarker }),
    });
    assert.ok([401, 503].includes(smallResponse.status));
    assert.equal(smallResponse.headers.get('cache-control'), 'no-store');
    assert.ok(logs.some((entry) => entry.includes('CMS request body omitted')));
    assert.equal(logs.some((entry) => entry.includes(bodyMarker)), false);

    const oversizedResponse = await fetch(`${instance.url}/api/admin/website-contents`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 'x'.repeat(257 * 1024) }),
    });
    assert.equal(oversizedResponse.status, 413);
    assert.equal(oversizedResponse.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await oversizedResponse.json(), { success: false, message: 'Request body is too large.' });
  } finally {
    console.log = originalLog;
    console.error = originalError;
    await close(instance.server);
  }
});

test('initializer requires explicit production confirmation and both expected Neon identities before inspecting the database', async () => {
  let queried = false;
  const pool = { query: async () => { queried = true; return { rows: [] }; } };
  const endpoint = { host: 'ep.example.neon.tech', database: 'fitpod_db' };
  await assert.rejects(runInitializer({ pool, service: {}, production: true, endpoint, environment: { NODE_ENV: 'production' } }), /explicit production approval/);
  assert.equal(queried, false);
  const environment = {
    NODE_ENV: 'production', WEBSITE_CONTENTS_INIT_CONFIRM: PRODUCTION_CONFIRMATION,
    WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE: 'fitpod_db', WEBSITE_CONTENTS_INIT_EXPECTED_HOST: 'ep.example.neon.tech',
  };
  await assert.rejects(runInitializer({ pool, service: {}, production: true, endpoint, environment: { ...environment, WEBSITE_CONTENTS_INIT_EXPECTED_HOST: 'wrong.neon.tech' } }), /endpoint does not match/);
  assert.equal(queried, false);
});

test('production dry run verifies the schema and reports nine targets without calling the writer', async () => {
  const expectedColumns = [
    ['id', 'uuid', 'NO', 'gen_random_uuid()', null, true, false],
    ['content_key', 'character varying', 'NO', null, 32, false, true],
    ['draft_content', 'jsonb', 'NO', null, null, false, false],
    ['published_content', 'jsonb', 'YES', null, null, false, false],
    ['version', 'integer', 'NO', '1', null, false, false],
    ['published_version', 'integer', 'YES', null, null, false, false],
    ['created_at', 'timestamp with time zone', 'NO', 'now()', null, false, false],
    ['updated_at', 'timestamp with time zone', 'NO', 'now()', null, false, false],
    ['published_at', 'timestamp with time zone', 'YES', null, null, false, false],
  ].map(([column_name, data_type, is_nullable, column_default, character_maximum_length, is_primary_key, is_unique]) => ({
    column_name, data_type, is_nullable, column_default, character_maximum_length, is_primary_key, is_unique,
  }));
  const checks = [
    'website_contents_phase03_target_key_check', 'website_contents_phase03_version_check',
    'website_contents_phase03_draft_structure_check', 'website_contents_phase03_published_structure_check',
    'website_contents_phase03_publication_metadata_check',
  ].map((conname) => ({ conname }));
  const statements = [];
  const pool = { query: async (sql) => {
    statements.push(sql);
    if (sql.includes('current_database()')) return { rows: [{ database_name: 'fitpod_db' }] };
    if (sql.includes('information_schema.columns')) return { rows: expectedColumns };
    if (sql.includes('pg_constraint')) return { rows: checks };
    if (sql.includes('SELECT content_key')) return { rows: [{ content_key: 'home' }, { content_key: 'faq' }] };
    throw new Error(`Unexpected query: ${sql}`);
  } };
  let initialized = false;
  const service = { initializeDefaults: async () => { initialized = true; } };
  const environment = {
    NODE_ENV: 'production', WEBSITE_CONTENTS_INIT_CONFIRM: PRODUCTION_CONFIRMATION,
    WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE: 'fitpod_db', WEBSITE_CONTENTS_INIT_EXPECTED_HOST: 'ep.example.neon.tech',
  };
  const result = await runInitializer({ pool, service, production: true, dryRun: true, endpoint: { host: 'ep.example.neon.tech', database: 'fitpod_db' }, environment });
  assert.equal(result.dryRun, true);
  assert.deepEqual(result.targets, TARGET_KEYS);
  assert.deepEqual(result.wouldSkip.sort(), ['faq', 'home']);
  assert.deepEqual(result.wouldInsert.sort(), TARGET_KEYS.filter((key) => !['faq', 'home'].includes(key)).sort());
  assert.equal(initialized, false);
  assert.ok(statements.every((sql) => /^SELECT/i.test(sql.trim())));
});

test('production initialization delegates only after identity and schema checks', async () => {
  const pool = { query: async (sql) => {
    if (sql.includes('current_database()')) return { rows: [{ database_name: 'fitpod_db' }] };
    if (sql.includes('information_schema.columns')) return { rows: [
      { column_name: 'id', data_type: 'uuid', is_nullable: 'NO', column_default: 'gen_random_uuid()', is_primary_key: true },
      { column_name: 'content_key', data_type: 'character varying', is_nullable: 'NO', character_maximum_length: 32, is_unique: true },
      ...[
        ['draft_content', 'jsonb', 'NO'], ['published_content', 'jsonb', 'YES'], ['version', 'integer', 'NO'],
        ['published_version', 'integer', 'YES'], ['created_at', 'timestamp with time zone', 'NO'],
        ['updated_at', 'timestamp with time zone', 'NO'], ['published_at', 'timestamp with time zone', 'YES'],
      ].map(([column_name, data_type, is_nullable]) => ({ column_name, data_type, is_nullable,
        column_default: column_name === 'version' ? '1' : ['created_at', 'updated_at'].includes(column_name) ? 'now()' : null })),
    ] };
    if (sql.includes('pg_constraint')) return { rows: [
      'target_key', 'version', 'draft_structure', 'published_structure', 'publication_metadata',
    ].map((part) => ({ conname: `website_contents_phase03_${part}_check` })) };
    throw new Error(`Unexpected query: ${sql}`);
  } };
  const environment = {
    NODE_ENV: 'production', WEBSITE_CONTENTS_INIT_CONFIRM: PRODUCTION_CONFIRMATION,
    WEBSITE_CONTENTS_INIT_EXPECTED_DATABASE: 'fitpod_db', WEBSITE_CONTENTS_INIT_EXPECTED_HOST: 'ep.example.neon.tech',
  };
  let initialized = false;
  const service = { initializeDefaults: async () => { initialized = true; return { inserted: [], skipped: TARGET_KEYS }; } };
  assert.deepEqual(await runInitializer({ pool, service, production: true, endpoint: { host: 'ep.example.neon.tech', database: 'fitpod_db' }, environment }), { inserted: [], skipped: TARGET_KEYS });
  assert.equal(initialized, true);
});

test('migration has no destructive DDL and explicitly validates pre-existing column and JSON structure', () => {
  const sql = fs.readFileSync(path.resolve(__dirname, '../database/migrations/20261207_create_website_contents.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.website_contents/);
  assert.match(sql, /actual_column_count <> 9/);
  assert.match(sql, /RAISE EXCEPTION 'Existing website_contents schema is incompatible/);
  assert.match(sql, /draft_content \? 'sections'/);
  assert.match(sql, /published_version IS NOT NULL/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM/i);
});

const listen = async (app) => new Promise((resolve, reject) => {
  const server = app.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${address.port}` });
  });
  server.once('error', reject);
});

const close = async (server) => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
