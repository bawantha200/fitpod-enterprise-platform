const { fullPermissions } = require('../src/modules/staff/services/adminPolicy');
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createWebsiteContentImageController } = require('../src/modules/website-content/controllers/websiteContentImageController');
const { createAdminWebsiteContentRouter } = require('../src/modules/website-content/routes/adminWebsiteContentRoutes');
const { createWebsiteContentService } = require('../src/modules/website-content/services/websiteContentService');
const { CONTENT_KEYS, getDefaultContent } = require('../src/modules/website-content/content/websiteContentContracts');
const { FIELD_PATHS, createWebsiteContentImageReferenceRepository } = require('../src/modules/website-content/repositories/websiteContentImageReferenceRepository');

const request = (overrides = {}) => ({
  params: { contentKey: 'home' },
  body: Buffer.from('bounded image bytes'),
  user: { id: 'admin-1' },
  get(name) {
    return ({ 'x-website-content-field': 'sections.hero.backgroundImage',
      'x-website-content-version': '7', 'content-type': 'image/png' })[name.toLowerCase()];
  },
  ...overrides,
});

const response = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test('authenticated upload controller prepares a target-bound operation before execution', async () => {
  const calls = [];
  const controller = createWebsiteContentImageController({
    contentService: { async getAdminContent(key) { assert.equal(key, 'home'); return { id: 'row-1', version: 7 }; } },
    imageLifecycleService: {
      async prepareUpload(args) { calls.push(['prepare', args]); return { operationId: 'operation-1' }; },
      async executePreparedUpload(args) {
        calls.push(['execute', args]);
        return { assetId: 'asset-1', secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/id.webp',
          format: 'webp', bytes: 20, width: 2, height: 2 };
      },
    },
  });
  const res = response();
  await controller.upload(request(), res, (error) => { throw error; });
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.data.secureUrl, 'https://res.cloudinary.com/demo/image/upload/v1/id.webp');
  assert.deepEqual(calls[0][1], { module: 'M06', category: 'website-content', actorId: 'admin-1',
    targetRecordId: 'row-1', targetKey: 'home', fieldPath: 'sections.hero.backgroundImage', expectedContentVersion: 7 });
  assert.equal(calls[1][1].operationId, 'operation-1');
  assert.deepEqual(calls[1][1].buffer, Buffer.from('bounded image bytes'));
  assert.equal(calls[1][1].declaredMimeType, 'image/png');
});

test('invalid image field and stale versions fail before preparing an operation', async () => {
  let prepared = false;
  const controller = createWebsiteContentImageController({
    contentService: { async getAdminContent() { return { id: 'row-1', version: 8 }; } },
    imageLifecycleService: { async prepareUpload() { prepared = true; }, async executePreparedUpload() {} },
  });
  const invalidPathResponse = response();
  await controller.upload(request({ get(name) {
    return ({ 'x-website-content-field': 'sections.hero.constructor', 'x-website-content-version': '7', 'content-type': 'image/png' })[name.toLowerCase()];
  } }), invalidPathResponse, (error) => { throw error; });
  assert.equal(invalidPathResponse.body.code, 'INVALID_WEBSITE_IMAGE_TARGET');

  const staleResponse = response();
  await controller.upload(request(), staleResponse, (error) => { throw error; });
  assert.equal(staleResponse.statusCode, 409);
  assert.equal(staleResponse.body.code, 'VERSION_CONFLICT');
  assert.equal(prepared, false);
});

test('unexpected persistence failures are returned without exposing the underlying error', async () => {
  const controller = createWebsiteContentImageController({
    contentService: { async getAdminContent() { throw new Error('database credential or SQL detail'); } },
    imageLifecycleService: { async prepareUpload() { throw new Error('must not prepare'); }, async executePreparedUpload() {} },
  });
  const res = response();
  await controller.upload(request(), res, () => assert.fail('unexpected errors are handled safely'));
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.code, 'IMAGE_OPERATION_FAILED');
  assert.equal(res.body.message.includes('database credential'), false);
});

test('Admin middleware is registered before bounded raw image parsing', () => {
  const auth = (_req, _res, next) => next();
  const upload = (_req, _res, next) => next();
  const router = createAdminWebsiteContentRouter({ requireAdmin: auth, uploadHandler: upload });
  const authIndex = router.stack.findIndex((layer) => layer.handle === auth);
  const uploadRoute = router.stack.find((layer) => layer.route?.path === '/:contentKey/images');
  assert.ok(authIndex >= 0);
  assert.ok(uploadRoute);
  assert.ok(authIndex < router.stack.indexOf(uploadRoute));
  const handlers = uploadRoute.route.stack.map((layer) => layer.handle);
  assert.equal(handlers.at(-1), upload);
  assert.equal(handlers.length, 8);
  assert.notEqual(handlers[6], handlers[7]);
});

const managedUrl = 'https://res.cloudinary.com/demo/image/upload/v1/managed.webp';

const serviceFixture = ({ updateRow, currentRow, useRealReferences = false, failReferenceInsert = false }) => {
  const references = [];
  const assetLookups = [];
  const statements = [];
  const client = {
    async query(sql, params) {
      statements.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('UPDATE website_contents')) return { rows: updateRow ? [updateRow] : [] };
      if (sql.startsWith('SELECT id FROM website_contents')) return { rows: [{ id: updateRow.id }] };
      if (sql.startsWith('SELECT id FROM image_assets')) return { rows: params[0].map((id) => ({ id })) };
      if (sql.startsWith('INSERT INTO m06_website_content_image_references')) {
        if (failReferenceInsert) throw new Error('Fixture reference insert failure');
        references.push(params);
      }
      return { rows: [] };
    },
    release() {},
  };
  const service = createWebsiteContentService({
    async getAdminContent() { return currentRow; },
    async saveDraft() { return null; },
    async publishDraft() { return null; },
  }, {
    db: { async connect() { return client; } },
    assetRepository: { async findManagedWebsiteImageByUrl(url) {
      assetLookups.push(url);
      return url === managedUrl ? { id: 'asset-1' } : null;
    } },
    referenceRepository: useRealReferences
      ? createWebsiteContentImageReferenceRepository({ db: client })
      : { async replaceReferences(args) { references.push(args); } },
  });
  return { service, references, assetLookups, statements };
};

test('all nine targets commit Save Draft and Publish with the real image-reference repository', async () => {
  for (const contentKey of CONTENT_KEYS) {
    const paths = FIELD_PATHS[contentKey] || [];
    for (const attachImages of paths.length ? [false, true] : [false]) {
      const content = getDefaultContent(contentKey);
      if (attachImages) {
        for (const path of paths) {
          const segments = path.replace(/\[(\d+)\]/g, '.$1').split('.');
          const field = segments.pop();
          const section = segments.reduce((value, segment) => value[segment], content);
          section[field] = managedUrl;
        }
      }
      const row = { id: 'row-1', version: 8, draft_content: content, published_content: content, published_version: 8 };
      for (const referenceType of ['draft', 'published']) {
        const fixture = serviceFixture({ updateRow: row, currentRow: row, useRealReferences: true });
        const result = referenceType === 'draft'
          ? await fixture.service.saveDraft(contentKey, content, 7)
          : await fixture.service.publishDraft(contentKey, 7);
        const message = `${contentKey} ${referenceType} (managed URLs: ${attachImages})`;
        assert.equal(result, row, message);
        assert.equal(fixture.statements[0], 'BEGIN', message);
        assert.equal(fixture.statements.at(-1), 'COMMIT', message);
        assert.ok(fixture.statements.some((sql) => sql.includes('UPDATE website_contents')), message);
        assert.equal(fixture.statements.some((sql) => sql.startsWith('DELETE FROM m06_website_content_image_references')), Boolean(paths.length), message);
        assert.equal(fixture.assetLookups.length, paths.length, message);
        const expected = attachImages ? paths.map((path) => [row.id, contentKey, 'asset-1', path, referenceType, 8]) : [];
        assert.deepEqual(fixture.references, expected, message);
      }
    }
  }
});

test('stale and invalid CMS mutations do not commit any content or reference changes', async () => {
  for (const contentKey of ['faq', 'home']) {
    const content = getDefaultContent(contentKey);
    const currentRow = { id: 'row-1', version: 8, draft_content: content };
    const stale = serviceFixture({ currentRow, useRealReferences: true });
    const conflict = { code: 'VERSION_CONFLICT', statusCode: 409 };
    await assert.rejects(stale.service.saveDraft(contentKey, content, 7), conflict);
    await assert.rejects(stale.service.publishDraft(contentKey, 7), conflict);
    assert.deepEqual(stale.statements.filter((sql) => !sql.includes('UPDATE website_contents')), ['BEGIN', 'COMMIT', 'BEGIN', 'COMMIT']);
    assert.equal(stale.references.length, 0);

    const invalid = serviceFixture({ currentRow: { ...currentRow, draft_content: {} }, useRealReferences: true });
    await assert.rejects(invalid.service.saveDraft(contentKey, {}, 8), { code: 'VALIDATION_FAILED', statusCode: 400 });
    await assert.rejects(invalid.service.publishDraft(contentKey, 8), { code: 'VALIDATION_FAILED', statusCode: 400 });
    assert.deepEqual(invalid.statements, []);
  }
});

test('a managed reference insert failure rolls back both draft and publication mutations', async () => {
  const content = getDefaultContent('home');
  content.sections.hero.backgroundImage = managedUrl;
  const row = { id: 'row-1', version: 8, draft_content: content, published_content: content, published_version: 8 };
  const fixture = serviceFixture({ updateRow: row, currentRow: row, useRealReferences: true, failReferenceInsert: true });
  await assert.rejects(fixture.service.saveDraft('home', content, 7), { code: 'WEBSITE_CONTENT_ERROR', statusCode: 500 });
  await assert.rejects(fixture.service.publishDraft('home', 7), { code: 'WEBSITE_CONTENT_ERROR', statusCode: 500 });
  assert.deepEqual(fixture.statements.filter((sql) => ['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)), ['BEGIN', 'ROLLBACK', 'BEGIN', 'ROLLBACK']);
  assert.equal(fixture.statements.filter((sql) => sql.includes('UPDATE website_contents')).length, 2);
  assert.equal(fixture.statements.filter((sql) => sql.startsWith('INSERT INTO m06_website_content_image_references')).length, 2);
});

test('explicit Save Draft atomically updates draft references for registered M06 URLs only', async () => {
  const content = getDefaultContent('home');
  content.sections.hero.backgroundImage = 'https://res.cloudinary.com/demo/image/upload/v1/managed.webp';
  content.sections.ourPod.image = '/assets/default-pod.webp';
  const row = { id: 'row-1', version: 8, draft_content: content };
  const fixture = serviceFixture({ updateRow: row, currentRow: row });
  const saved = await fixture.service.saveDraft('home', content, 7);
  assert.equal(saved, row);
  assert.deepEqual(fixture.references[0], { websiteContentId: 'row-1', contentKey: 'home',
    assetByPath: { 'sections.hero.backgroundImage': 'asset-1' }, referenceType: 'draft', contentVersion: 8 });
  assert.deepEqual(fixture.assetLookups, [content.sections.hero.backgroundImage, content.sections.ourPod.image, content.sections.cafe.image]);
});

test('explicit Publish updates published references in the same versioned transaction', async () => {
  const draft = getDefaultContent('about');
  draft.sections.hero.image = 'https://res.cloudinary.com/demo/image/upload/v1/managed.webp';
  const current = { id: 'row-2', version: 3, draft_content: draft };
  const published = { id: 'row-2', version: 4, published_version: 4, published_content: draft };
  const fixture = serviceFixture({ updateRow: published, currentRow: current });
  const result = await fixture.service.publishDraft('about', 3);
  assert.equal(result, published);
  assert.deepEqual(fixture.references[0], { websiteContentId: 'row-2', contentKey: 'about',
    assetByPath: { 'sections.hero.image': 'asset-1' }, referenceType: 'published', contentVersion: 4 });
});

test('unregistered Cloudinary URLs cannot be saved as untracked external image references', async () => {
  const content = getDefaultContent('home');
  content.sections.hero.backgroundImage = 'https://res.cloudinary.com/other-account/image/upload/unknown.webp';
  const row = { id: 'row-1', version: 8, draft_content: content };
  const fixture = serviceFixture({ updateRow: row, currentRow: row });
  await assert.rejects(fixture.service.saveDraft('home', content, 7), { code: 'UNREGISTERED_MANAGED_IMAGE', statusCode: 400 });
  assert.equal(fixture.references.length, 0);
});

const startServer = async (router) => {
  const app = express();
  app.use('/api/admin/website-contents', router);
  app.use((error, _req, res, _next) => res.status(error.statusCode || error.status || 500).json({ success: false }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}/api/admin/website-contents/home/images` };
};

const sendImage = (url) => fetch(url, { method: 'POST', headers: {
  'Content-Type': 'image/png', 'X-Website-Content-Field': 'sections.hero.backgroundImage', 'X-Website-Content-Version': '1',
}, body: Buffer.from([1, 2, 3]) });

test('upload API rejects excess concurrent requests before invoking the handler', async () => {
  let entered = 0;
  let release;
  let ready;
  const bothEntered = new Promise((resolve) => { ready = resolve; });
  const hold = new Promise((resolve) => { release = resolve; });
  const { server, url } = await startServer(createAdminWebsiteContentRouter({
    requireAdmin: (req, _res, next) => { req.adminPermissions = fullPermissions; req.user = { id: 'admin-concurrency-test' }; next(); },
    uploadHandler: async (_req, res) => {
      entered += 1;
      if (entered === 2) ready();
      await hold;
      res.status(201).json({ success: true });
    },
  }));
  try {
    const first = sendImage(url);
    const second = sendImage(url);
    await bothEntered;
    const rejected = await sendImage(url);
    assert.equal(rejected.status, 503);
    assert.equal((await rejected.json()).code, 'IMAGE_UPLOAD_BUSY');
    release();
    assert.deepEqual((await Promise.all([first, second])).map((res) => res.status), [201, 201]);
  } finally {
    release();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('upload API enforces raw body size and per-Admin request rate limits', async () => {
  let handled = 0;
  const { server, url } = await startServer(createAdminWebsiteContentRouter({
    requireAdmin: (req, _res, next) => { req.adminPermissions = fullPermissions; req.user = { id: 'admin-rate-test' }; next(); },
    uploadHandler: (_req, res) => { handled += 1; res.status(201).json({ success: true }); },
  }));
  try {
    const oversized = await fetch(url, { method: 'POST', headers: {
      'Content-Type': 'image/png', 'X-Website-Content-Field': 'sections.hero.backgroundImage', 'X-Website-Content-Version': '1',
    }, body: Buffer.alloc(5 * 1024 * 1024 + 1) });
    assert.equal(oversized.status, 413);
    assert.equal(handled, 0);
    const statuses = [];
    for (let index = 0; index < 11; index += 1) statuses.push((await sendImage(url)).status);
    assert.deepEqual(statuses, [...Array(9).fill(201), 429, 429]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
