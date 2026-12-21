const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const jwt = require('jsonwebtoken');
const { validationResult } = require('express-validator');

process.env.DATABASE_URL = 'postgres://pricing_test:fake@127.0.0.1:1/fitpod_test';

const {
  createAdminBookingPricingRepository,
  createAdminBookingPricingTransactionRunner,
  MUTATION_LOCK_NAMESPACE,
  MUTATION_LOCK_KEY,
} = require('../src/modules/booking/repositories/adminBookingPricingRepository');
const {
  createAdminBookingPricingService,
  assertDefaultRuleInvariant,
} = require('../src/modules/booking/services/adminBookingPricingService');
const { createAdminBookingPricingController } = require('../src/modules/booking/controllers/adminBookingPricingController');
const {
  rejectUnknownFields,
  validatePricingRequest,
  validatePricingRuleId,
  validateCreatePricingRule,
  validateUpdatePricingRule,
  validatePricingActivation,
  isValidConcurrencyTimestamp,
} = require('../src/modules/booking/validators/adminBookingPricingValidators');
const { failClosedAdminPricing, createAdminBookingPricingRouter } = require('../src/modules/booking/routes/adminBookingPricingRoutes');
const bookingModule = require('../src/modules/booking');

const DEFAULT_ID = '11111111-1111-4111-8111-111111111111';
const SPECIAL_ID = '22222222-2222-4222-8222-222222222222';
const INACTIVE_ID = '33333333-3333-4333-8333-333333333333';
const token = '2026-12-10T10:20:30.123456Z';
const baseSpecial = (overrides = {}) => ({
  rule_name: 'Evening Rate', start_time: '17:00', end_time: '21:00',
  price_per_hour: '2500.50', applicable_days: [1, 2, 3, 4, 5],
  ...overrides,
});

const pricingRows = () => [
  {
    id: DEFAULT_ID, rule_name: 'Default Booking Price', start_time: null, end_time: null,
    price_per_hour: '2000.00', is_default: true, is_active: true,
    applicable_days: [0, 1, 2, 3, 4, 5, 6], created_at: token, updated_at: token,
  },
  {
    id: SPECIAL_ID, ...baseSpecial(), is_default: false, is_active: true,
    created_at: token, updated_at: token,
  },
  {
    id: INACTIVE_ID, ...baseSpecial({ rule_name: 'Weekend Rate', start_time: '08:00', end_time: '12:00', applicable_days: [0, 6] }),
    is_default: false, is_active: false, created_at: token, updated_at: token,
  },
];

const createMemoryPricingStore = (initialRows = pricingRows(), {
  transactionRunner = (work) => work(), events = [],
} = {}) => {
  let rows = structuredClone(initialRows);
  let tick = 1;
  let transactionCount = 0;
  const newTimestamp = () => `2026-12-10T10:20:30.${String(123456 + tick++).padStart(6, '0')}Z`;
  const find = (id, source = rows) => source.find((rule) => String(rule.id) === String(id));
  const methodsFor = (source) => ({
    getPricingRulesForUpdate: async () => { events.push('RULES_READ'); return structuredClone(source); },
    createPricingRule: async (fields) => {
      const rule = {
        id: '44444444-4444-4444-8444-444444444444', ...structuredClone(fields),
        is_default: false, is_active: true, created_at: newTimestamp(), updated_at: newTimestamp(),
      };
      source.push(rule);
      return structuredClone(rule);
    },
    updatePricingRule: async (id, fields, expected) => {
      const rule = find(id, source);
      if (!rule || rule.updated_at !== expected) return null;
      Object.assign(rule, structuredClone(fields), { updated_at: newTimestamp() });
      return structuredClone(rule);
    },
    setPricingRuleActive: async (id, active, expected) => {
      const rule = find(id, source);
      if (!rule || rule.updated_at !== expected) return null;
      Object.assign(rule, { is_active: active, updated_at: newTimestamp() });
      return structuredClone(rule);
    },
  });

  const pricingRepository = {
    listPricingRules: async () => structuredClone(rows),
    getPricingRuleById: async (id) => structuredClone(find(id) || null),
  };
  const executeTransaction = async (work) => {
    transactionCount += 1;
    const draft = structuredClone(rows);
    const result = await work(methodsFor(draft));
    rows = draft;
    return result;
  };
  const withTransaction = (work) => transactionRunner(() => executeTransaction(work));
  return {
    service: createAdminBookingPricingService({ pricingRepository, withTransaction }),
    rows: () => structuredClone(rows),
    transactionCount: () => transactionCount,
  };
};

const responseMock = () => ({
  statusCode: 200,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

const runValidation = async (validators, req) => {
  for (const validator of validators) await validator.run(req);
  return validationResult(req).array();
};

test('list and detail return default and inactive pricing rules', async () => {
  const { service } = createMemoryPricingStore();
  const rules = await service.listPricingRules();
  assert.equal(rules.length, 3);
  assert.equal(rules.some((rule) => !rule.is_active), true);
  assert.equal((await service.getPricingRule(INACTIVE_ID)).is_active, false);
  await assert.rejects(service.getPricingRule('99999999-9999-4999-8999-999999999999'), { statusCode: 404, code: 'PRICING_RULE_NOT_FOUND' });
});

test('create always assigns a special active rule and preserves decimal strings', async () => {
  const { service, rows } = createMemoryPricingStore();
  const created = await service.createPricingRule(baseSpecial({ applicable_days: [0], start_time: '12:00', end_time: '13:00' }));
  assert.equal(created.is_default, false);
  assert.equal(created.is_active, true);
  assert.equal(created.price_per_hour, '2500.50');
  assert.equal(rows().length, 4);
});

test('accepts the maximum NUMERIC(10,2) hourly price without floating-point conversion', async () => {
  const { service } = createMemoryPricingStore();
  const created = await service.createPricingRule(baseSpecial({ price_per_hour: '99999999.99', applicable_days: [0] }));
  assert.equal(created.price_per_hour, '99999999.99');
});

test('default permits name and price edits but protects schedule, identity, and active state', async () => {
  const { service } = createMemoryPricingStore();
  const updated = await service.updatePricingRule(DEFAULT_ID, {
    rule_name: 'Base Rate', price_per_hour: '2100.75', expected_updated_at: token,
  });
  assert.equal(updated.rule_name, 'Base Rate');
  assert.equal(updated.price_per_hour, '2100.75');
  assert.deepEqual(updated.applicable_days, [0, 1, 2, 3, 4, 5, 6]);

  const second = createMemoryPricingStore();
  await assert.rejects(second.service.updatePricingRule(DEFAULT_ID, {
    applicable_days: [1], expected_updated_at: token,
  }), { statusCode: 409, code: 'PROTECTED_PRICING_RULE' });
  await assert.rejects(second.service.setPricingRuleActivation(DEFAULT_ID, false, token), {
    statusCode: 409, code: 'PROTECTED_PRICING_RULE',
  });
});

test('special rule edits validate fields and update only permitted data', async () => {
  const { service } = createMemoryPricingStore();
  const updated = await service.updatePricingRule(SPECIAL_ID, {
    rule_name: 'Updated Evening Rate', price_per_hour: '2600.00', expected_updated_at: token,
  });
  assert.equal(updated.rule_name, 'Updated Evening Rate');
  assert.equal(updated.price_per_hour, '2600.00');
  assert.equal(updated.is_active, true);
  assert.equal(updated.start_time, '17:00');
});

test('active overlap checks allow adjacent intervals, different weekdays, and ignore inactive rules', async () => {
  const adjacent = createMemoryPricingStore();
  await adjacent.service.createPricingRule(baseSpecial({ rule_name: 'Adjacent', start_time: '21:00', end_time: '22:00' }));

  const differentDay = createMemoryPricingStore();
  await differentDay.service.createPricingRule(baseSpecial({ rule_name: 'Saturday Rate', applicable_days: [6] }));

  const inactiveOnly = pricingRows().filter((rule) => rule.id !== SPECIAL_ID);
  const ignoredInactive = createMemoryPricingStore(inactiveOnly);
  await ignoredInactive.service.createPricingRule(baseSpecial({ rule_name: 'New Evening' }));

  const overlapping = createMemoryPricingStore();
  await assert.rejects(overlapping.service.createPricingRule(baseSpecial({ start_time: '20:00', end_time: '22:00' })), {
    statusCode: 409, code: 'PRICING_RULE_OVERLAP',
  });
});

test('activation and deactivation are confirmed service operations with live counts', async () => {
  const { service } = createMemoryPricingStore();
  const deactivated = await service.setPricingRuleActivation(SPECIAL_ID, false, token);
  assert.equal(deactivated.is_active, false);
  let rules = await service.listPricingRules();
  assert.equal(rules.filter((rule) => rule.is_active).length, 1);
  assert.equal(rules.filter((rule) => !rule.is_active).length, 2);
  const activated = await service.setPricingRuleActivation(INACTIVE_ID, true, token);
  assert.equal(activated.is_active, true);
  const reactivated = await service.setPricingRuleActivation(SPECIAL_ID, true, deactivated.updated_at);
  assert.equal(reactivated.is_active, true);
  rules = await service.listPricingRules();
  assert.equal(rules.filter((rule) => rule.is_active).length, 3);
  assert.equal(rules.filter((rule) => !rule.is_active).length, 0);
});

test('all mutations use the same advisory lock before pricing-rule reads', async () => {
  const events = [];
  const locks = [];
  const client = {
    query: async (sql, values) => {
      if (sql.includes('pg_advisory_xact_lock')) { events.push('ADVISORY_LOCK'); locks.push(values); }
      else events.push(sql);
      return { rows: [] };
    },
    release() {},
  };
  const runner = createAdminBookingPricingTransactionRunner({ connect: async () => client });
  const store = createMemoryPricingStore(pricingRows(), { events, transactionRunner: runner });
  const { service } = store;
  await service.createPricingRule(baseSpecial({ applicable_days: [0] }));
  const updated = await service.updatePricingRule(INACTIVE_ID, {
    rule_name: 'Updated weekend', expected_updated_at: token,
  });
  await service.setPricingRuleActivation(INACTIVE_ID, true, updated.updated_at);
  assert.equal(store.transactionCount(), 3);
  assert.equal(locks.length, 3);
  assert.deepEqual(locks, Array.from({ length: 3 }, () => [MUTATION_LOCK_NAMESPACE, MUTATION_LOCK_KEY]));
  let nextSearchFrom = 0;
  for (let mutation = 0; mutation < 3; mutation += 1) {
    const lockIndex = events.indexOf('ADVISORY_LOCK', nextSearchFrom);
    const readIndex = events.indexOf('RULES_READ', lockIndex + 1);
    const commitIndex = events.indexOf('COMMIT', readIndex + 1);
    assert.ok(lockIndex >= nextSearchFrom && lockIndex < readIndex && readIndex < commitIndex);
    nextSearchFrom = commitIndex + 1;
  }
});

test('reactivation rejects overlap and leaves the inactive rule unchanged', async () => {
  const overlappingInactive = {
    ...pricingRows()[2], applicable_days: [1], start_time: '18:00', end_time: '20:00',
  };
  const { service, rows } = createMemoryPricingStore([pricingRows()[0], pricingRows()[1], overlappingInactive]);
  await assert.rejects(service.setPricingRuleActivation(INACTIVE_ID, true, token), {
    statusCode: 409, code: 'PRICING_RULE_OVERLAP',
  });
  assert.equal(rows().find((rule) => rule.id === INACTIVE_ID).is_active, false);
});

test('rejects invalid rules and fails safely when the active default invariant is broken', async () => {
  const { service } = createMemoryPricingStore();
  await assert.rejects(service.createPricingRule(baseSpecial({ price_per_hour: '100000000.00' })), { statusCode: 400 });
  await assert.rejects(service.createPricingRule(baseSpecial({ rule_name: '   ' })), { statusCode: 400 });
  await assert.rejects(service.createPricingRule(baseSpecial({ applicable_days: [] })), { statusCode: 400 });
  await assert.rejects(service.createPricingRule(baseSpecial({ start_time: '23:00', end_time: '02:00' })), { statusCode: 400 });
  await assert.rejects(service.createPricingRule(baseSpecial({ start_time: '21:00', end_time: '21:00' })), { statusCode: 400 });
  assert.throws(() => assertDefaultRuleInvariant(pricingRows().filter((rule) => !rule.is_default)), {
    statusCode: 503, code: 'PRICING_CONFIGURATION_INVALID',
  });
  assert.throws(() => assertDefaultRuleInvariant([
    ...pricingRows(), { ...pricingRows()[0], id: '55555555-5555-4555-8555-555555555555' },
  ]), { statusCode: 503, code: 'PRICING_CONFIGURATION_INVALID' });

  const validDefault = pricingRows()[0];
  const invalidDefaults = [
    { ...validDefault, applicable_days: [] },
    { ...validDefault, applicable_days: [0, 1, 2, 3, 4, 5] },
    { ...validDefault, applicable_days: [0, 1, 2, 3, 4, 5, 5] },
    { ...validDefault, applicable_days: [0, 1, 2, 3, 4, 5, 7] },
    { ...validDefault, applicable_days: null },
    { ...validDefault, start_time: '08:00' },
    { ...validDefault, end_time: '09:00' },
    { ...validDefault, start_time: '08:00', end_time: '09:00' },
  ];
  for (const invalidDefault of invalidDefaults) {
    assert.throws(() => assertDefaultRuleInvariant([invalidDefault]), {
      statusCode: 503, code: 'PRICING_CONFIGURATION_INVALID',
    });
  }
});

test('requires exact six-microsecond concurrency tokens and rejects stale updates', async () => {
  assert.equal(isValidConcurrencyTimestamp(token), true);
  assert.equal(isValidConcurrencyTimestamp('2026-02-30T10:20:30.123456Z'), false);
  const { service } = createMemoryPricingStore();
  await assert.rejects(service.updatePricingRule(SPECIAL_ID, {
    rule_name: 'Stale', expected_updated_at: '2026-12-10T10:20:30.123000Z',
  }), { statusCode: 409, code: 'STALE_PRICING_RULE' });
  await assert.rejects(service.setPricingRuleActivation(SPECIAL_ID, false, '2026-12-10T10:20:30.123000Z'), {
    statusCode: 409, code: 'STALE_PRICING_RULE',
  });
  const updated = await service.updatePricingRule(SPECIAL_ID, {
    rule_name: 'Exact token', expected_updated_at: '2026-12-10T10:20:30.123456Z',
  });
  assert.match(updated.updated_at, /^2026-12-10T10:20:30\.\d{6}Z$/);
  assert.ok(updated.updated_at > '2026-12-10T10:20:30.123456Z');
});

test('validators enforce identifiers, decimal/name/day/time/token and reject protected fields', async () => {
  const validRequest = { params: { id: SPECIAL_ID }, body: baseSpecial() };
  assert.equal((await runValidation(validatePricingRuleId, validRequest)).length, 0);
  assert.ok((await runValidation(validatePricingRuleId, { params: { id: 'not-a-uuid' }, body: {} })).length);
  assert.equal((await runValidation(validateCreatePricingRule, { body: baseSpecial() })).length, 0);
  for (const invalid of [
    baseSpecial({ rule_name: ' ' }), baseSpecial({ rule_name: 'x'.repeat(101) }),
    baseSpecial({ price_per_hour: '0.00' }), baseSpecial({ price_per_hour: '1.234' }),
    baseSpecial({ price_per_hour: '100000000.00' }), baseSpecial({ applicable_days: [1, 1] }),
    baseSpecial({ applicable_days: [7] }), baseSpecial({ applicable_days: ['1'] }),
    baseSpecial({ start_time: '24:00' }), baseSpecial({ end_time: null }),
  ]) assert.ok((await runValidation(validateCreatePricingRule, { body: invalid })).length);
  const invalidRequest = { body: baseSpecial({ price_per_hour: '0.00' }) };
  await runValidation(validateCreatePricingRule, invalidRequest);
  const validationResponse = responseMock();
  validatePricingRequest(invalidRequest, validationResponse, () => assert.fail('validation error must stop the request'));
  assert.equal(validationResponse.statusCode, 400);
  assert.equal(validationResponse.body.code, 'VALIDATION_FAILED');

  assert.equal((await runValidation(validateUpdatePricingRule, {
    body: { rule_name: 'Renamed', expected_updated_at: token },
  })).length, 0);
  assert.ok((await runValidation(validateUpdatePricingRule, { body: { expected_updated_at: token } })).length);
  assert.equal((await runValidation(validatePricingActivation, {
    body: { is_active: false, expected_updated_at: token },
  })).length, 0);
  assert.ok((await runValidation(validatePricingActivation, {
    body: { is_active: 'false', expected_updated_at: token },
  })).length);

  let statusCode;
  rejectUnknownFields(['rule_name'])({ body: { is_default: true } }, {
    status(code) { statusCode = code; return this; }, json() { return this; },
  }, () => assert.fail('protected field must be rejected'));
  assert.equal(statusCode, 400);
  for (const protectedBody of [
    { ...baseSpecial(), is_default: true },
    { ...baseSpecial(), is_active: false },
    { ...baseSpecial(), id: SPECIAL_ID },
    { rule_name: 'Renamed', is_active: false, expected_updated_at: token },
  ]) {
    statusCode = 0;
    rejectUnknownFields(['rule_name', 'start_time', 'end_time', 'price_per_hour', 'applicable_days', 'expected_updated_at'])(
      { body: protectedBody },
      { status(code) { statusCode = code; return this; }, json() { return this; } },
      () => assert.fail('unknown or protected pricing fields must be rejected'),
    );
    assert.equal(statusCode, 400);
  }
});

test('repository parameterizes mutations and returns decimal and timestamp values as text', async () => {
  const calls = [];
  const expectedRow = { id: SPECIAL_ID, price_per_hour: '2500.50', updated_at: token };
  const repo = createAdminBookingPricingRepository({
    query: async (sql, values) => { calls.push({ sql, values }); return { rows: [expectedRow] }; },
  });
  await repo.createPricingRule(baseSpecial({ rule_name: "Rate ' OR TRUE --" }));
  await repo.updatePricingRule(SPECIAL_ID, { rule_name: 'Safe name', price_per_hour: '2501.10' }, token);
  await repo.setPricingRuleActive(SPECIAL_ID, false, token);
  await repo.getPricingRulesForUpdate();
  assert.match(calls[0].sql, /FALSE, TRUE/);
  assert.match(calls[0].sql, /\$1[\s\S]*\$5/);
  assert.match(calls[0].sql, /price_per_hour::text/);
  assert.match(calls[0].sql, /SS\.US/);
  assert.doesNotMatch(calls[0].sql, /Rate ' OR TRUE/);
  assert.deepEqual(calls[0].values.slice(0, 4), ["Rate ' OR TRUE --", '17:00', '21:00', '2500.50']);
  assert.match(calls[1].sql, /updated_at = \$3::timestamptz/);
  assert.match(calls[1].sql, /GREATEST\(clock_timestamp\(\), updated_at \+ INTERVAL '1 microsecond'\)/);
  assert.deepEqual(calls[1].values.slice(-2), [token, SPECIAL_ID]);
  assert.deepEqual(calls[2].values, [false, SPECIAL_ID, token]);
  assert.match(calls[2].sql, /GREATEST\(clock_timestamp\(\), updated_at \+ INTERVAL '1 microsecond'\)/);
  assert.match(calls[3].sql, /FOR UPDATE/);
  assert.equal(expectedRow.price_per_hour, '2500.50');
});

test('mutation runner locks transaction, commits or rolls back, and always releases its client', async () => {
  const calls = [];
  const order = [];
  let releases = 0;
  const client = {
    query: async (sql, values) => { calls.push({ sql, values }); order.push(sql); return { rows: [] }; },
    release: () => { releases += 1; },
  };
  const runner = createAdminBookingPricingTransactionRunner({ connect: async () => client });
  assert.equal(await runner(async (transactionRepository) => {
    await transactionRepository.getPricingRulesForUpdate();
    order.push('VALIDATION_READ');
    return 'committed';
  }), 'committed');
  assert.deepEqual(calls.map(({ sql }) => sql.slice(0, 6)), ['BEGIN', 'SELECT', 'SELECT', 'COMMIT']);
  assert.ok(order.indexOf('SELECT pg_advisory_xact_lock($1, $2)') < order.indexOf('VALIDATION_READ'));
  assert.ok(order.indexOf('SELECT pg_advisory_xact_lock($1, $2)') < order.findIndex((sql) => sql.includes('FROM booking_pricing_rules')));
  assert.match(order[2], /FOR UPDATE/);
  assert.deepEqual(calls[1].values, [MUTATION_LOCK_NAMESPACE, MUTATION_LOCK_KEY]);
  assert.equal(releases, 1);

  calls.length = 0;
  await assert.rejects(runner(async () => { throw new Error('expected'); }), /expected/);
  assert.deepEqual(calls.map(({ sql }) => sql), ['BEGIN', 'SELECT pg_advisory_xact_lock($1, $2)', 'ROLLBACK']);
  assert.equal(releases, 2);
});

test('controller uses the response envelope and sanitizes unexpected failures', async () => {
  const controller = createAdminBookingPricingController({
    listPricingRules: async () => pricingRows(),
    getPricingRule: async () => { throw Object.assign(new Error('secret SQL and connection details'), { statusCode: 500 }); },
  });
  const ok = responseMock();
  await controller.list({}, ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.length, 3);

  const failure = responseMock();
  await controller.get({ params: { id: SPECIAL_ID } }, failure);
  assert.equal(failure.statusCode, 500);
  assert.equal(failure.body.code, 'BOOKING_PRICING_ERROR');
  assert.doesNotMatch(failure.body.message, /secret|SQL|connection/);
});

test('controller success statuses and response values match create/update/activation contracts', async () => {
  const responseRule = {
    ...pricingRows()[1], updated_at: '2026-12-10T10:20:30.123456Z', price_per_hour: '99999999.99',
  };
  const controller = createAdminBookingPricingController({
    createPricingRule: async () => responseRule,
    updatePricingRule: async () => responseRule,
    setPricingRuleActivation: async (_id, active) => ({ ...responseRule, is_active: active }),
  });
  const created = responseMock();
  await controller.create({ body: baseSpecial() }, created);
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.data.price_per_hour, '99999999.99');
  assert.equal(created.body.data.updated_at, '2026-12-10T10:20:30.123456Z');

  const updated = responseMock();
  await controller.update({ params: { id: SPECIAL_ID }, body: { rule_name: 'Updated', expected_updated_at: token } }, updated);
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.data.updated_at, '2026-12-10T10:20:30.123456Z');

  for (const isActive of [true, false]) {
    const activation = responseMock();
    await controller.activation({
      params: { id: SPECIAL_ID }, body: { is_active: isActive, expected_updated_at: token },
    }, activation);
    assert.equal(activation.statusCode, 200);
    assert.equal(activation.body.data.is_active, isActive);
  }
});

test('controller emits specified validation, missing, overlap, and stale errors', async () => {
  const makeError = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
  const controller = createAdminBookingPricingController({
    createPricingRule: async () => { throw makeError(400, 'VALIDATION_FAILED', 'Invalid fields.'); },
    getPricingRule: async () => { throw makeError(404, 'PRICING_RULE_NOT_FOUND', 'Pricing rule not found.'); },
    setPricingRuleActivation: async () => { throw makeError(409, 'PRICING_RULE_OVERLAP', 'Pricing overlap.'); },
    updatePricingRule: async () => { throw makeError(409, 'STALE_PRICING_RULE', 'Stale rule.'); },
  });
  const cases = [
    [controller.create, { body: {} }, 400, 'VALIDATION_FAILED'],
    [controller.get, { params: { id: SPECIAL_ID } }, 404, 'PRICING_RULE_NOT_FOUND'],
    [controller.activation, { params: { id: SPECIAL_ID }, body: { is_active: true, expected_updated_at: token } }, 409, 'PRICING_RULE_OVERLAP'],
    [controller.update, { params: { id: SPECIAL_ID }, body: { rule_name: 'Stale', expected_updated_at: token } }, 409, 'STALE_PRICING_RULE'],
  ];
  for (const [handler, request, status, code] of cases) {
    const response = responseMock();
    await handler(request, response);
    assert.equal(response.statusCode, status);
    assert.equal(response.body.code, code);
  }
});

test('router fails closed without injected verified Admin middleware', () => {
  const router = createAdminBookingPricingRouter();
  assert.equal(typeof router, 'function');
  const registeredRoutes = router.stack.filter((layer) => layer.route).map((layer) => `${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`);
  assert.deepEqual(registeredRoutes, [
    'GET /', 'GET /:id', 'POST /', 'PATCH /:id/activation', 'PATCH /:id',
  ]);
  const response = responseMock();
  failClosedAdminPricing({}, response);
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'ADMIN_AUTH_UNAVAILABLE');
  assert.equal(bookingModule.createAdminBookingPricingRouter, createAdminBookingPricingRouter);
  const appSource = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/app.js'), 'utf8');
  assert.match(appSource, /createAdminBookingPricingRouter\(\{\s*verifiedAdminMiddleware:\s*requireAdminAuth\s*\}\)/);
  assert.match(appSource, /app\.use\(['"]\/api\/admin\/booking-pricing['"]/);
});

test('mounted pricing API rejects anonymous, Customer, and non-Admin Staff requests without database access', async (t) => {
  const appPath = require.resolve('../src/app');
  const previousApp = require.cache[appPath];
  const previousEnv = Object.fromEntries(['JWT_SECRET', 'STAFF_JWT_SIGNING_KEY'].map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previousApp) require.cache[appPath] = previousApp;
    else delete require.cache[appPath];
  });

  const signingKey = randomBytes(32);
  process.env.STAFF_JWT_SIGNING_KEY = signingKey.toString('base64url');
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  delete require.cache[appPath];
  const app = require(appPath);
  app.locals.adminPersistentSessions = undefined;
  app.locals.staffAuthorization = {
    signingKey,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async (id) => ({ id, user_type: 'STAFF', role: 'CAFE_STAFF' }) },
  };

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const url = `http://127.0.0.1:${server.address().port}/api/admin/booking-pricing`;
  const customerToken = jwt.sign({ userId: randomUUID() }, process.env.JWT_SECRET, { expiresIn: 60 });
  const unauthorizedStaffToken = jwt.sign({
    userId: randomUUID(), userType: 'STAFF', role: 'ADMIN', purpose: 'staff-access',
  }, signingKey, { algorithm: 'HS256', issuer: 'fitpod', audience: 'fitpod-admin', jwtid: randomUUID(), expiresIn: 60 });

  for (const [headers, expectedStatus] of [
    [{}, 401],
    [{ Authorization: `Bearer ${customerToken}` }, 401],
    [{ Authorization: `Bearer ${unauthorizedStaffToken}` }, 403],
  ]) {
    const response = await fetch(url, { headers });
    assert.equal(response.status, expectedStatus);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    await response.text();
  }
});
