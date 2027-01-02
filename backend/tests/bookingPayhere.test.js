const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../src/shared/db/db');
const bookingPayhereRepository = require('../src/modules/booking/repositories/bookingPayhereRepository');
const bookingPayhereService = require('../src/modules/booking/services/bookingPayhereService');
const payhereService = require('../src/modules/payments/services/payhereService');
const crypto = require('crypto');

function ephemeral(t, name, value = crypto.randomBytes(32).toString('hex')) {
  const prior = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (prior === undefined) delete process.env[name];
    else process.env[name] = prior;
  });
}

const bookingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

test('paused Sandbox booking checkout never creates or resumes an attempt on either channel', async (t) => {
  const prior = process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
  process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = 'true';
  t.after(() => {
    if (prior === undefined) delete process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED;
    else process.env.PAYHERE_SANDBOX_CHECKOUT_PAUSED = prior;
  });
  for (const channel of ['web', 'native']) {
    await assert.rejects(bookingPayhereService.createCheckout({
      bookingId, userId: 'customer-user-id', channel,
      getPayhereNotifyUrl: () => { throw new Error('Unexpected notify setup'); },
    }, {
      repository: { createCheckoutOrder: () => { throw new Error('Unexpected checkout write'); } },
      payhereService: { getConfig: () => ({ sandbox: true }) },
    }), { statusCode: 503, code: 'PAYHERE_CHECKOUT_PAUSED' });
  }
  const status = await bookingPayhereService.getCheckoutStatus(
    { bookingId, userId: 'customer-user-id', orderId: 'BK-existing' },
    { repository: { getCheckoutStatus: async () => ({ order_id: 'BK-existing', payment_status: 'PENDING' }) } }
  );
  assert.equal(status.status, 'PENDING');
});

test('direct PayHere checkout uses the booking amount, ID, merchant and callback URL', async () => {
  const previousBaseUrl = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://fitpod.example/';
  const received = {};
  try {
    const checkout = await bookingPayhereService.createCheckout(
      { bookingId, userId: 'customer-user-id' },
      {
        repository: {
          createCheckoutOrder: async (args) => {
            Object.assign(received, args);
            return {
              bookingId,
              orderId: args.orderId,
              amount: 4321.5,
              firstName: 'Test',
              lastName: 'Customer',
              email: 'customer@example.com',
              phone: '0770000000',
            };
          },
        },
        payhereService: {
          getConfig: () => ({ merchantId: 'merchant', merchantSecret: 'secret', sandbox: true }),
          generateOrderId: (prefix) => `${prefix}-TEST-ORDER`,
          formatAmount: (amount) => Number(amount).toFixed(2),
          generateCheckoutHash: (input) => {
            received.hashInput = input;
            return 'CHECKOUT_HASH';
          },
        },
      }
    );

    assert.equal(received.bookingId, bookingId);
    assert.equal(checkout.bookingId, bookingId);
    assert.equal(checkout.orderId, 'BK-TEST-ORDER');
    assert.equal(checkout.amount, '4321.50');
    assert.equal(checkout.currency, 'LKR');
    assert.equal(checkout.notifyUrl, 'https://fitpod.example/api/bookings/payhere/notify');
    assert.equal(checkout.hash, 'CHECKOUT_HASH');
    assert.equal(received.hashInput.orderId, checkout.orderId);
    assert.equal(received.hashInput.amount, 4321.5);
  } finally {
    if (previousBaseUrl === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = previousBaseUrl;
  }
});

test('Simple LAN sends booking notifications to the sandbox intake and returns a pending order without checkout fields', async t => {
  const payhere = require('../src/modules/payments');
  const notifyUrl = 'https://fixture.invalid/api/wallet/payhere/notify';
  t.mock.method(payhereService, 'getConfig', () => ({ merchantId: 'fixture', merchantSecret: 'test', sandbox: true, notifyUrl }));
  const input = { bookingId, userId: 'customer', simpleLan: true, getPayhereNotifyUrl: async () => notifyUrl };
  const repository = { createCheckoutOrder: async () => ({ bookingId, orderId: 'BK-TEST', amount: 100 }) };
  const checkout = await bookingPayhereService.createCheckout(input, { repository, payhereService: payhere });
  assert.equal(checkout.notifyUrl, notifyUrl);
  const pending = { bookingId, orderId: 'BK-TEST', status: 'pending' };
  repository.createCheckoutOrder = async () => pending;
  assert.deepEqual(await bookingPayhereService.createCheckout(input, { repository }), pending);
  await assert.rejects(bookingPayhereService.createCheckout({ ...input, getPayhereNotifyUrl: async () => null }, {
    repository: { createCheckoutOrder: () => assert.fail('Unexpected payment write') },
  }), { statusCode: 503, code: 'PAYHERE_UNAVAILABLE' });
});

test('PayHere retries reuse the order without extending the five-minute booking expiry', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT u.email, u.name FROM customer_profiles')) return { rows: [{ email: 'customer@example.com' }] };
      if (normalized.startsWith('SELECT b.id, b.customer_id')) {
        return { rows: [{
          id: bookingId, customer_id: 'customer-profile', total_amount: '4321.50',
          payment_status: 'PENDING', booking_status: 'PENDING', booking_type: 'SOLO', group_ready: true,
          hold_expires_at: new Date(Date.now() + 60000), hold_expired: false,
          name: 'Test Customer', phone: '0770000000',
        }] };
      }
      if (normalized.startsWith('SELECT merchant_order_id')) return { rows: [{ merchant_order_id: 'BK-EXISTING' }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  });

  try {
    const result = await bookingPayhereRepository.createCheckoutOrder({
      bookingId, userId: 'customer-user', orderId: 'BK-NEW',
    });
    assert.equal(result.orderId, 'BK-EXISTING');
    assert.ok(!statements.some((sql) => sql.startsWith('UPDATE bookings')));
    assert.ok(!statements.some((sql) => sql.startsWith('INSERT INTO payments')));
  } finally {
    pool.connect = originalConnect;
  }
});

test('manual group PayHere checkout cannot create an order', async (t) => {
  const statements = [];
  t.mock.method(pool, 'connect', async () => ({
    query: async (sql) => {
      statements.push(sql.trim());
      return { rows: [{ booking_type: 'SHARED', booking_status: 'PENDING', payment_status: 'PENDING', email: 'fixture@example.test' }] };
    },
    release() {},
  }));
  await assert.rejects(bookingPayhereRepository.createCheckoutOrder({
    bookingId, userId: 'customer-user', orderId: 'BK-NOT-CREATED',
  }), { statusCode: 409, message: /do not support PayHere/ });
  assert.ok(!statements.some((sql) => sql.startsWith('INSERT INTO payments')));
  assert.equal(statements.at(-1), 'ROLLBACK');
});

test('successful direct PayHere notification completes only its booking and creates an access passcode', async (t) => {
  ephemeral(t, 'ACCESS_PASSCODE_ENCRYPTION_KEY');
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT p.id AS payment_id')) {
        return { rows: [{
          payment_id: 'payment-1', booking_id: bookingId, amount: '4321.50',
          payment_status: 'PENDING', booking_status: 'PENDING', booking_type: 'SOLO', group_ready: true,
          booking_payment_status: 'PENDING', group_ready: true, start_time: new Date(Date.now() + 3600000),
          end_time: new Date(Date.now() + 7200000),
          hold_expires_at: new Date(Date.now() + 900000),
        }] };
      }
      if (normalized.startsWith('SELECT pods.status')) return { rowCount: 1, rows: [{ status: 'AVAILABLE' }] };
      if (normalized.startsWith('SELECT 1 FROM booking_passcodes')) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release: () => {},
  });

  try {
    const result = await bookingPayhereRepository.processNotification({
      orderId: 'BK-TEST-ORDER', amount: '4321.50', currency: 'LKR', statusCode: '2', paymentId: 'ph-transaction-1',
      expected: { id: 'payment-1', booking_id: bookingId, amount: '4321.50' },
    });
    assert.deepEqual(result, { outcome: 'paid', bookingId });
    assert.ok(statements.some(({ sql, params }) => sql.includes("SET status = 'SUCCESS'") && params[0] === 'payment-1'));
    assert.ok(statements.some(({ sql, params }) => sql.startsWith('INSERT INTO booking_passcodes') && params[0] === bookingId));
    assert.ok(statements.some(({ sql, params }) => sql.includes("payment_status = 'COMPLETED'") && params[0] === bookingId));
    assert.ok(statements.some(({ sql }) => sql === 'COMMIT'));
  } finally {
    pool.connect = originalConnect;
  }
});

test('unsuccessful and chargeback PayHere notifications use separate paths without confirming a booking', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT p.id AS payment_id')) {
        return { rows: [{
          payment_id: 'payment-2', booking_id: bookingId, amount: '4321.50',
          payment_status: 'PENDING', booking_status: 'PENDING', booking_type: 'SOLO', group_ready: true,
          booking_payment_status: 'PENDING', group_ready: true, start_time: new Date(Date.now() + 3600000),
          end_time: new Date(Date.now() + 7200000),
          hold_expires_at: new Date(Date.now() + 900000),
        }] };
      }
      if (normalized.includes('to_regprocedure')) return { rows: [{ ready: true }] };
      if (normalized.includes('record_payhere_payment_review')) return { rows: [{ retained: true }] };
      return { rowCount: 1, rows: [] };
    },
    release: () => {},
  });

  try {
    for (const [statusCode, outcome, statement] of [
      ['0','pending','COMMIT'],
      ['-1','cancelled','cancel_payhere_booking_payment'],
      ['-2','failed',"SET status = 'FAILED'"],
      ['-3','chargeback_review_required','record_payhere_payment_review'],
    ]) {
      statements.length = 0;
      const result = await bookingPayhereRepository.processNotification({
        orderId: `BK-TEST-ORDER-${statusCode}`,
        amount: '4321.50',
        currency: 'LKR',
        statusCode,
        paymentId: `ph-status-${statusCode}`,
      });
      assert.deepEqual(result, { outcome });
      assert.ok(statements.some(({ sql }) => sql.includes(statement)));
      assert.ok(!statements.some(({ sql }) => sql.includes("SET status = 'CONFIRMED'") || sql.includes("SET status = 'SUCCESS'")));
      assert.ok(!statements.some(({ sql }) => sql.startsWith('INSERT INTO booking_passcodes')));
    }
  } finally {
    pool.connect = originalConnect;
  }
});

test('late PayHere success is recorded for reconciliation without reviving an expired booking', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  let paymentStatus = 'PENDING';
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT p.id AS payment_id')) {
        return { rows: [{
          payment_id: 'late-payment', booking_id: bookingId, amount: '4321.50',
          payment_status: paymentStatus, booking_status: 'EXPIRED',
          gateway_transaction_id: paymentStatus === 'SUCCESS' ? 'ph-late-transaction' : null,
          booking_payment_status: 'PENDING', hold_expired: true,
        }] };
      }
      if (normalized.startsWith('UPDATE payments')) paymentStatus = 'SUCCESS';
      return { rowCount: 1, rows: [] };
    },
    release: () => {},
  });

  try {
    const notification = {
      orderId: 'BK-LATE-ORDER', amount: '4321.50', currency: 'LKR',
      statusCode: '2', paymentId: 'ph-late-transaction',
      expected: { id: 'late-payment', booking_id: bookingId, amount: '4321.50' },
    };
    const first = await bookingPayhereRepository.processNotification(notification);
    assert.deepEqual(first, { outcome: 'late_payment_reconciliation_required', bookingId });
    assert.ok(statements.some(({ sql }) => sql.includes("SET status = 'SUCCESS'")));
    assert.ok(!statements.some(({ sql }) => sql.includes("SET status = 'CONFIRMED'") || sql.includes("SET payment_status = 'COMPLETED'")));
    assert.ok(!statements.some(({ sql }) => sql.startsWith('INSERT INTO booking_passcodes')));

    statements.length = 0;
    const duplicate = await bookingPayhereRepository.processNotification(notification);
    assert.deepEqual(duplicate, { outcome: 'already_processed' });
    assert.ok(!statements.some(({ sql }) => sql.startsWith('UPDATE payments')));
  } finally {
    pool.connect = originalConnect;
  }
});

test('verified captures after cancellation or expiry are retained without confirming the booking', async (t) => {
  let paymentStatus;
  const statements = [];
  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);
      if (normalized.startsWith('SELECT pods.status')) return { rowCount: 1, rows: [{ status: 'AVAILABLE' }] };
      if (normalized.startsWith('SELECT p.id AS payment_id')) return { rows: [{
        payment_id: 'closed-payment', booking_id: bookingId, customer_id: 'customer', amount: '4321.50',
        payment_status: paymentStatus, booking_status: 'CANCELLED',
      }] };
      if (normalized.includes('to_regprocedure')) return { rows: [{ ready: true }] };
      if (normalized.includes('record_payhere_payment_review')) return { rows: [{ retained: true }] };
      return { rows: [] };
    },
    release() {},
  }));
  for (paymentStatus of ['CANCELLED', 'EXPIRED']) {
    statements.length = 0;
    const result = await bookingPayhereRepository.processNotification({
      orderId: 'BK-CLOSED', amount: '4321.50', currency: 'LKR', statusCode: '2', paymentId: 'receipt-closed',
      expected: { id: 'closed-payment', booking_id: bookingId, customer_id: 'customer', amount: '4321.50' },
    });
    assert.deepEqual(result, { outcome: 'late_payment_reconciliation_required' });
    assert.ok(statements.some(sql => sql.includes('record_payhere_payment_review') && sql.includes('LATE_SUCCESS')));
    assert.ok(statements.every(sql => !/^(UPDATE|INSERT) /.test(sql)));
    assert.equal(statements.at(-1), 'COMMIT');
  }
});

test('a signed chargeback reaches durable review without invoking capture Retrieval', async () => {
  const notification = { orderId: 'BK-DISPUTED', amount: '4321.50', currency: 'LKR', statusCode: '-3', paymentId: 'receipt-disputed' };
  const result = await bookingPayhereService.processSignedNotification(notification, {
    lookup: () => assert.fail('Chargeback is a review event, not a capture'),
    repository: { processNotification: body => {
      assert.equal(body, notification);
      return { outcome: 'chargeback_review_required' };
    } },
  });
  assert.deepEqual(result, { outcome: 'chargeback_review_required' });
});

test('invalid PayHere notification signatures are rejected before repository updates', async () => {
  let repositoryCalled = false;
  const result = await bookingPayhereService.processNotification(
    { order_id: 'BK-TEST-ORDER' },
    {
      payhereService: { verifyNotification: () => false },
      repository: { processNotification: async () => { repositoryCalled = true; } },
    }
  );
  assert.deepEqual(result, { outcome: 'invalid_signature' });
  assert.equal(repositoryCalled, false);
});

test('valid BK notification signatures reach booking processing while Sandbox checkout is paused', async (t) => {
  ephemeral(t, 'PAYHERE_SANDBOX', 'true');
  ephemeral(t, 'PAYHERE_SANDBOX_CHECKOUT_PAUSED', 'true');
  ephemeral(t, 'PAYHERE_MERCHANT_ID');
  ephemeral(t, 'PAYHERE_MERCHANT_SECRET');
  ephemeral(t, 'PAYHERE_WEB_MERCHANT_SECRET');
  const config = payhereService.getConfig();
  const body = {
    merchant_id: config.merchantId,
    order_id: 'BK-TEST-ORDER',
    payhere_amount: '4321.50',
    payhere_currency: 'LKR',
    status_code: '2',
    payment_id: 'ph-transaction-2',
  };
  const md5Upper = (value) => crypto.createHash('md5').update(String(value)).digest('hex').toUpperCase();
  body.md5sig = md5Upper(
    `${body.merchant_id}${body.order_id}${body.payhere_amount}${body.payhere_currency}${body.status_code}${md5Upper(config.merchantSecret)}`
  );
  let processed = null;

  const result = await bookingPayhereService.processNotification(body, {
    lookup: async () => ({ order_id: body.order_id, payment_id: body.payment_id,
      amount: body.payhere_amount, currency: 'LKR', status: 'RECEIVED' }),
    repository: {
      findCaptureTarget: async () => ({ amount: body.payhere_amount }),
      processNotification: async (data) => {
        processed = data;
        return { outcome: 'paid', bookingId };
      },
    },
  });

  assert.deepEqual(result, { outcome: 'paid', bookingId });
  assert.equal(processed.orderId, body.order_id);
  assert.equal(processed.amount, body.payhere_amount);
  assert.equal(processed.statusCode, body.status_code);
});
