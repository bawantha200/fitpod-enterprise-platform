const test = require('node:test');
const assert = require('node:assert/strict');
const { validationResult } = require('express-validator');
const { createPodRepository } = require('../src/modules/booking/repositories/podRepository');
const { createAdminPodService } = require('../src/modules/booking/services/adminPodService');
const { createAdminPodController } = require('../src/modules/booking/controllers/adminPodController');
const { validatePodId, validateCreatePod, validateUpdatePod, rejectUnsupportedFields } = require('../src/modules/booking/validators/adminPodValidators');

const ID = '11111111-1111-4111-8111-111111111111';
const row = (overrides = {}) => ({
  id: ID, name: 'Studio One', location: null, description: null, capacity: 1,
  equipment: [], image_url: null, hourly_rate: '2200.00', status: 'AVAILABLE',
  created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const runValidation = async (validators, req) => {
  for (const validator of validators) await validator.run(req);
  return validationResult(req).array();
};

test('Admin pod list includes statuses and numeric values without changing public list fields', async () => {
  const calls = [];
  const repo = createPodRepository({
    query: async (sql, values) => { calls.push({ sql, values }); return { rows: [row()] }; },
  });
  const result = await createAdminPodService(repo).listPods();
  assert.equal(result[0].hourly_rate, 2200);
  assert.equal(result[0].capacity, 1);
  assert.match(calls[0].sql, /deleted_at IS NULL/);
  assert.match(calls[0].sql, /status/);
  assert.doesNotMatch(calls[0].sql, /tuya_device_id/);
  await repo.getAllPods();
  assert.doesNotMatch(calls[1].sql, /created_at, updated_at/);
  assert.doesNotMatch(calls[1].sql, /tuya_device_id/);
});

test('detail returns 404 for missing or deleted pods', async () => {
  const service = createAdminPodService({ getPodById: async () => null });
  await assert.rejects(service.getPod(ID), { statusCode: 404, message: 'Pod not found.' });
});

test('create returns record and maps duplicate Tuya constraint to 409', async () => {
  const service = createAdminPodService({
    createPod: async () => row({ hourly_rate: '0.00' }),
    getPodById: async () => null,
  });
  assert.equal((await service.createPod({ name: 'Studio One' })).hourly_rate, 0);
  const duplicate = createAdminPodService({ createPod: async () => { throw { code: '23505', constraint: 'pods_tuya_device_id_key' }; } });
  await assert.rejects(duplicate.createPod({ name: 'Studio One' }), { statusCode: 409 });
});

test('updates editable fields with parameters and updated_at, and never interpolate values', async () => {
  let captured;
  const repo = createPodRepository({
    query: async (sql, values) => { captured = { sql, values }; return { rows: [row({ name: values[0] })] }; },
  });
  await repo.updatePod(ID, { name: 'New Name', hourly_rate: '123.45', equipment: ['Rack'] });
  assert.match(captured.sql, /name = \$1/);
  assert.match(captured.sql, /hourly_rate = \$2/);
  assert.match(captured.sql, /equipment = \$3/);
  assert.match(captured.sql, /updated_at = NOW\(\)/);
  assert.deepEqual(captured.values, ['New Name', '123.45', '["Rack"]', ID]);
  assert.doesNotMatch(captured.sql, /New Name|123\.45/);
});

test('validation accepts supported fields and rejects bad UUID, capacity, canonical pricing edits, and protected fields', async () => {
  assert.equal((await runValidation(validatePodId, { params: { id: ID } })).length, 0);
  assert.ok((await runValidation(validatePodId, { params: { id: 'POD-1' } })).length);
  assert.equal((await runValidation(validateCreatePod, { body: { name: 'Studio', capacity: '2', equipment: ['Rack'] } })).length, 0);
  assert.ok((await runValidation(validateCreatePod, { body: { name: '', capacity: '0', hourly_rate: '-1' } })).length >= 2);
  assert.ok((await runValidation(validateUpdatePod, { body: { name: 'x'.repeat(101) } })).length);
  assert.ok((await runValidation(validateUpdatePod, { body: {} })).length);
  let pricingStatus;
  rejectUnsupportedFields({ body: { hourly_rate: '99.50' } }, { status(code) { pricingStatus = code; return this; }, json() {} }, () => assert.fail('pod hourly rate passed'));
  assert.equal(pricingStatus, 400);
  let statusCode;
  rejectUnsupportedFields({ body: { status: 'OCCUPIED' } }, { status(code) { statusCode = code; return this; }, json() {} }, () => assert.fail('unsupported field passed'));
  assert.equal(statusCode, 400);
});

test('controller handlers are independently testable with mocked service and preserve response envelope', async () => {
  const controller = createAdminPodController({ listPods: async () => [row()] });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await controller.list({}, res, (error) => { throw error; });
  assert.equal(res.code, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data[0].id, ID);
});
