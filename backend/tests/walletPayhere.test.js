const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const walletRepository = require('../src/modules/payments/repositories/walletRepository');
const payhere = require('../src/modules/payments/services/payhereService');
const walletController = require('../src/modules/payments/controllers/walletController');
const bookingPayhereRepository = require('../src/modules/booking/repositories/bookingPayhereRepository');

const md5Upper = (value) => crypto.createHash('md5').update(String(value)).digest('hex').toUpperCase();
const notification = (secret, orderId) => {
  const fields = {
    merchant_id: 'merchant-test',
    order_id: orderId,
    payhere_amount: '500.00',
    payhere_currency: 'LKR',
    status_code: '2',
  };
  return {
    ...fields,
    md5sig: md5Upper(`${fields.merchant_id}${fields.order_id}${fields.payhere_amount}${fields.payhere_currency}${fields.status_code}${md5Upper(secret)}`),
  };
};

test('the Sandbox pause blocks new wallet handoffs before database access and can be reversed', async (t) => {
  const prior = process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
  process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = 'true';
  t.after(() => {
    if (prior === undefined) delete process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
    else process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = prior;
  });
  t.mock.method(payhere, 'getConfig', () => ({ sandbox: true }));
  const query = t.mock.method(pool, 'query', async () => { throw new Error('Unexpected database access'); });
  for (const platform of ['web', 'mobile']) {
    await assert.rejects(walletController.createTopup(
      { user: { id: 'customer-user' }, body: { amount: 500, platform, requestKey: crypto.randomUUID() } },
      {}, error => { throw error; }
    ), { statusCode: 503, code: 'PAYHERE_CHECKOUT_PAUSED' });
  }
  assert.equal(query.mock.callCount(), 0);
  assert.doesNotThrow(() => payhere.requireCheckoutOpen({ sandbox: false }));
  process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = 'false';
  assert.doesNotThrow(() => payhere.requireCheckoutOpen({ sandbox: true }));
});

test('web and mobile wallet top-ups select their own merchant secret and format LKR amounts', async (t) => {
  const originalGenerateHash = payhere.generateCheckoutHash;
  const hashInputs = [];
  t.mock.method(pool, 'query', async () => ({
    rows: [{ id: 'customer-user', name: 'FitPod Customer', email: 'customer@example.test', phone: '0770000000' }],
  }));
  t.mock.method(walletRepository, 'createTopup', async ({orderId}) => ({orderId}));
  t.mock.method(payhere, 'getConfig', () => ({
    merchantId: 'merchant-test',
    merchantSecret: 'mobile-test-secret',
    webMerchantSecret: 'web-test-secret',
    sandbox: true,
    notifyUrl: 'https://notify.example/api/wallet/payhere/notify',
  }));
  t.mock.method(payhere, 'generateOrderId', (prefix) => `${prefix}-TEST-ORDER`);
  t.mock.method(payhere, 'generateCheckoutHash', (input) => {
    hashInputs.push(input);
    return originalGenerateHash(input);
  });

  for (const { platform, prefix, secret } of [
    { platform: 'web', prefix: 'WB', secret: 'web-test-secret' },
    { platform: undefined, prefix: 'WT', secret: 'mobile-test-secret' },
  ]) {
    let statusCode;
    let payload;
    const res = {
      status(code) { statusCode = code; return this; },
      json(value) { payload = value; return this; },
    };
    await walletController.createTopup({
      user: { id: 'customer-user' },
      body: { amount: 500, requestKey: require('node:crypto').randomUUID(), ...(platform && { platform }) },
    }, res, (error) => { throw error; });

    const checkout = payload.data;
    const hashInput = hashInputs.at(-1);
    assert.equal(statusCode, 201);
    assert.equal(checkout.orderId, `${prefix}-TEST-ORDER`);
    assert.equal(checkout.merchantId, 'merchant-test');
    assert.equal(checkout.notifyUrl, 'https://notify.example/api/wallet/payhere/notify');
    assert.equal(checkout.amount, '500.00');
    assert.equal(checkout.currency, 'LKR');
    assert.equal(checkout.sandbox, true);
    if (platform === 'web') assert.match(checkout.checkoutUrl, /sandbox\.payhere\.lk/);
    else assert.equal(checkout.checkoutUrl, undefined);
    assert.equal(hashInput.merchantSecret, secret);
    assert.equal(hashInput.amount, 500);
    assert.equal(hashInput.currency, 'LKR');
    assert.equal(checkout.hash, originalGenerateHash({
      ...hashInput,
      merchantSecret: secret,
    }));
  }
});

test('Simple LAN requires a sandbox callback and phone before creating a top-up', async t => {
  const config = { sandbox: true, merchantId: 'fixture', merchantSecret: 'test',
    notifyUrl: 'https://fixture.invalid/api/wallet/payhere/notify' };
  t.mock.method(payhere, 'getConfig', () => config);
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 'customer', email: 'fixture@example.invalid', phone: '' }] }));
  t.mock.method(walletRepository, 'createTopup', () => assert.fail('Unexpected order'));
  let verifiedUrl = config.notifyUrl;
  const res = { locals: { simpleLan: true, getPayhereNotifyUrl: async () => verifiedUrl },
    status(code) { this.code = code; return this; }, json(value) { return value; } };
  const post = () => walletController.createTopup({ user: { id: 'customer' }, body: { amount: 500 } }, res, e => { throw e; });
  await assert.rejects(post(), { statusCode: 400, message: /phone number/ });
  assert.throws(() => payhere.requireSandboxPhone('invalid'), { statusCode: 400 });
  assert.equal(payhere.requireSandboxPhone('077 000 0000'), '0770000000');
  assert.equal(payhere.requireSandboxPhone('+94 77 000 0000'), '+94770000000');
  config.sandbox = false;
  await assert.rejects(post(), { statusCode: 503 });
  config.sandbox = true;
  verifiedUrl = 'http://fixture.invalid/api/wallet/payhere/notify';
  await assert.rejects(post(), { statusCode: 503 });
  verifiedUrl = null;
  await assert.rejects(post(), { statusCode: 503, code: 'PAYHERE_UNAVAILABLE' });
});

test('no canonical email rejects a top-up before creating an order', async (t) => {
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 'customer-user', email: null }] }));
  t.mock.method(walletRepository, 'createTopup', () => assert.fail('top-up attempted'));
  t.mock.method(payhere, 'generateOrderId', () => assert.fail('PayHere order attempted'));
  await assert.rejects(walletController.createTopup({ user: { id: 'customer-user' }, body: { amount: 500 } },
    {}, error => { throw error; }), { statusCode: 403, message: /Email verification is currently unavailable/ });
});

test('PayHere checkout uses canonical email and rejects missing email before inserting a payment', async (t) => {
  let email = null;
  const queries = [];
  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);
      if (sql.includes('SELECT u.email, u.name FROM customer_profiles')) return { rows: [{ email, name: 'Customer' }] };
      if (sql.includes('FROM bookings b')) return { rows: [{ id: 'booking', customer_id: 'customer',
        total_amount: '500.00', booking_status: 'PENDING', payment_status: 'PENDING', name: 'Customer' }] };
      return { rows: [] };
    },
    release() {},
  }));
  const order = { bookingId: 'booking', userId: 'customer', orderId: 'fixture-order' };
  await assert.rejects(bookingPayhereRepository.createCheckoutOrder(order), { statusCode: 403 });
  assert.equal(queries[0], 'BEGIN');
  assert.ok(queries.some(sql => sql.includes('FROM bookings b')));
  assert.equal(queries.some(sql => sql.includes('INSERT INTO payments')), false);
  assert.equal(queries.at(-1), 'ROLLBACK');
  assert.equal(queries.length, 5);
  assert.match(queries[1], /WITH runtime AS/);
  assert.match(queries[2], /FROM bookings b/);
  assert.doesNotMatch(queries[2], /JOIN users|u\.email|u\.name|FOR SHARE OF u/);
  assert.match(queries[3], /SELECT u\.email, u\.name FROM customer_profiles[\s\S]+FOR SHARE OF u/);
  assert.equal(queries[4], 'ROLLBACK');
  assert.ok(!queries.some(sql => sql.includes('INSERT INTO payments')));
  queries.length = 0;
  email = 'customer@example.invalid';
  const checkout = await bookingPayhereRepository.createCheckoutOrder(order);
  assert.equal(checkout.email, email);
  assert.equal(checkout.firstName, 'Customer');
  assert.ok(queries.some(sql => sql.includes('INSERT INTO payments')));
  assert.equal(queries.at(-1), 'COMMIT');
});

test('PayHere notifications verify and process wallet credits while Sandbox checkout is paused', async (t) => {
  const previous = {
    PAYHERE_SANDBOX: process.env.PAYHERE_SANDBOX,
    PAYHERE_SANDBOX_CHECKOUT_PAUSED: process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED,
    PAYHERE_MERCHANT_ID: process.env.PAYHERE_MERCHANT_ID,
    PAYHERE_MERCHANT_SECRET: process.env.PAYHERE_MERCHANT_SECRET,
    PAYHERE_WEB_MERCHANT_SECRET: process.env.PAYHERE_WEB_MERCHANT_SECRET,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.PAYHERE_SANDBOX = 'true';
  process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = 'true';
  process.env.PAYHERE_MERCHANT_ID = 'merchant-test';
  process.env.PAYHERE_MERCHANT_SECRET = 'mobile-test-secret';
  process.env.PAYHERE_WEB_MERCHANT_SECRET = 'web-test-secret';

  assert.equal(payhere.verifyNotification(notification('web-test-secret', 'WB-TEST-ORDER')), true);
  assert.equal(payhere.verifyNotification(notification('mobile-test-secret', 'WB-TEST-ORDER')), false);
  assert.equal(payhere.verifyNotification(notification('mobile-test-secret', 'WT-TEST-ORDER')), true);
  assert.equal(payhere.verifyNotification(notification('web-test-secret', 'WT-TEST-ORDER')), false);
  t.mock.method(pool, 'query', async () => ({ rowCount: 0 }));
  t.mock.method(walletRepository, 'findTopupByOrderId', async orderId => ({ orderId, amount: 500, currency: 'LKR' }));
  const settlement = require('../src/modules/payments/services/walletSettlement');
  const retrieval = t.mock.method(settlement, 'lookup', async orderId => ({
    order_id: orderId, payment_id: 'wallet-fixture', amount: '500.00', currency: 'LKR', status: 'RECEIVED',
  }));
  const markPaid = t.mock.method(walletRepository, 'markTopupPaid', async () => ({ credited: true }));
  const handler = walletController.createPayhereNotify(() => { throw new Error('Unexpected booking callback'); });
  const res = {
    status(code) { this.statusCode = code; return this; },
    send() { return this; },
  };
  await handler({ body: notification('mobile-test-secret', 'WB-TEST-ORDER') }, res, error => { throw error; });
  assert.equal(res.statusCode, 400);
  await handler({ body: { ...notification('web-test-secret', 'WB-TEST-ORDER'), payment_id: 'wallet-fixture' } },
    res, error => { throw error; });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(retrieval.mock.calls.map(call => call.arguments), [['WB-TEST-ORDER']]);
  assert.deepEqual(markPaid.mock.calls.map(call => call.arguments[0]), [{
    orderId: 'WB-TEST-ORDER', paymentId: 'wallet-fixture', amount: '500.00', currency: 'LKR',
    expected: { orderId: 'WB-TEST-ORDER', amount: 500, currency: 'LKR' },
  }]);
});

test('configured PayHere notify URL is preferred and trailing slashes are normalized', (t) => {
  const previous = {
    PAYHERE_NOTIFY_URL: process.env.PAYHERE_NOTIFY_URL,
    PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.PAYHERE_NOTIFY_URL = 'https://notify.example/api/wallet/payhere/notify/';
  process.env.PUBLIC_BASE_URL = 'https://ignored.example/';
  assert.equal(payhere.getConfig().notifyUrl, 'https://notify.example/api/wallet/payhere/notify');
  delete process.env.PAYHERE_NOTIFY_URL;
  assert.equal(payhere.getConfig().notifyUrl, 'https://ignored.example/api/wallet/payhere/notify');
});
