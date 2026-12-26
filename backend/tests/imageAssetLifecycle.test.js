const test = require('node:test');
const assert = require('node:assert/strict');
const { createImageAssetLifecycleService } = require('../src/services/imageAssetLifecycleService');

const createFixture = () => {
  const operations = new Map();
  const assets = new Map();
  const events = [];
  const db = { async connect() { return { async query(sql) { events.push(sql); }, release() {} }; } };
  const operationRepository = {
    async prepare(op) { operations.set(op.id, { ...op, operation_status: 'prepared', operation_type: op.type, provider_public_id: op.publicId, owner_module: op.module, media_category: op.category, provider_account: op.providerAccount, provider_environment: 'development' }); return operations.get(op.id); },
    async claim(id) { const op = operations.get(id); if (!op || op.operation_status !== 'prepared') return null; op.operation_status = 'claimed'; return op; },
    async setStatus(id, status) { operations.get(id).operation_status = status; },
    async get(id) { return operations.get(id); },
  };
  const assetRepository = {
    async create(asset) { assets.set(asset.publicId, asset); return asset; },
    async findById(id) { return assets.get(id) || null; },
    async updateStatus() {},
  };
  const storage = { async uploadPreparedImage(args) { events.push(['upload', args]); return { provider: 'cloudinary', publicId: args.publicId, assetId: 'asset-id', secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg', resourceType: 'image', deliveryType: 'upload', format: 'jpeg', bytes: 10, width: 1, height: 1, version: 1 }; } };
  const service = createImageAssetLifecycleService({ db, assetRepository, operationRepository, storage,
    getAccount: () => 'demo', generateOperationId: (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`; })(),
    generatePublicId: () => 'server-generated-public-id' });
  return { service, operations, assets, events };
};

test('prepared upload identity is persisted before provider dispatch and is server generated', async () => {
  const f = createFixture();
  const prepared = await f.service.prepareUpload({ module: 'M06', category: 'website-content' });
  assert.equal(f.operations.get(prepared.operationId).provider_public_id, 'server-generated-public-id');
  assert.equal(f.events.some((event) => Array.isArray(event) && event[0] === 'upload'), false);
  const result = await f.service.executePreparedUpload({ operationId: prepared.operationId, buffer: Buffer.from('fixture') });
  assert.equal(result.publicId, 'server-generated-public-id');
  assert.equal(f.operations.get(prepared.operationId).operation_status, 'completed');
  assert.equal(f.assets.has('server-generated-public-id'), true);
});

test('prepared operation executes at most once', async () => {
  const f = createFixture();
  const prepared = await f.service.prepareUpload({ module: 'M06', category: 'website-content' });
  await f.service.executePreparedUpload({ operationId: prepared.operationId, buffer: Buffer.from('fixture') });
  await assert.rejects(f.service.executePreparedUpload({ operationId: prepared.operationId, buffer: Buffer.from('fixture') }), { code: 'IMAGE_OPERATION_UNAVAILABLE' });
});
