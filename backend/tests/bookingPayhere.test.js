const assert = require('node:assert/strict');
const test = require('node:test');
const pool = require('../src/config/db');
const bookingPayhereRepository = require('../src/repositories/bookingPayhereRepository');
const bookingPayhereService = require('../src/services/bookingPayhereService');
const payhereService = require('../src/services/payhereService');
const crypto = require('crypto');

const bookingId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

test('successful direct PayHere notification completes only its booking and creates an access passcode', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT p.id AS payment_id')) {
        return { rows: [{
          payment_id: 'payment-1', booking_id: bookingId, amount: '4321.50',
          payment_status: 'PENDING', booking_status: 'ACTIVE',
          booking_payment_status: 'PENDING', start_time: new Date(Date.now() + 3600000),
          end_time: new Date(Date.now() + 7200000),
          hold_expires_at: new Date(Date.now() + 900000),
        }] };
      }
      if (normalized.startsWith('SELECT 1 FROM booking_passcodes')) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [] };
    },
    release: () => {},
  });

  try {
    const result = await bookingPayhereRepository.processNotification({
      orderId: 'BK-TEST-ORDER', amount: '4321.50', currency: 'LKR', statusCode: '2', paymentId: 'ph-transaction-1',
    });
    assert.deepEqual(result, { outcome: 'paid', bookingId });
    assert.ok(statements.some(({ sql, params }) => sql.includes("SET status = 'SUCCESS'") && params[0] === 'payment-1'));
    assert.ok(statements.some(({ sql, params }) => sql.startsWith('INSERT INTO booking_passcodes') && params[0] === bookingId));
    assert.ok(statements.some(({ sql, params }) => sql.includes("SET payment_status = 'COMPLETED'") && params[0] === bookingId));
    assert.ok(statements.some(({ sql }) => sql === 'COMMIT'));
  } finally {
    pool.connect = originalConnect;
  }
});

test('failed or cancelled direct PayHere notifications never mark a booking paid', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT p.id AS payment_id')) {
        return { rows: [{
          payment_id: 'payment-2', booking_id: bookingId, amount: '4321.50',
          payment_status: 'PENDING', booking_status: 'ACTIVE',
          booking_payment_status: 'PENDING', start_time: new Date(Date.now() + 3600000),
          end_time: new Date(Date.now() + 7200000),
          hold_expires_at: new Date(Date.now() + 900000),
        }] };
      }
      return { rowCount: 1, rows: [] };
    },
    release: () => {},
  });

  try {
    for (const statusCode of ['-1', '-2', '-3']) {
      statements.length = 0;
      const result = await bookingPayhereRepository.processNotification({
        orderId: `BK-TEST-ORDER-${statusCode}`,
        amount: '4321.50',
        currency: 'LKR',
        statusCode,
        paymentId: `ph-status-${statusCode}`,
      });
      assert.deepEqual(result, { outcome: 'failed' });
      assert.ok(statements.some(({ sql }) => sql.includes("SET status = 'FAILED'")));
      assert.ok(!statements.some(({ sql }) => sql.includes("SET payment_status = 'COMPLETED'")));
      assert.ok(!statements.some(({ sql }) => sql.startsWith('INSERT INTO booking_passcodes')));
    }
  } finally {
    pool.connect = originalConnect;
  }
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

test('valid BK notification signatures use the mobile merchant secret and reach booking processing', async () => {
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
    repository: {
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
