const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const express = require('express');
const { pgBin, startFixtureDatabase } = require('./fixtures/staffSessionPostgres');
const { createTwoRoundSandbox } = require('./twoRoundSandbox');

const guardedNeon = process.env.FITPOD_PAYHERE_REGRESSION_NEON === '1';
const price = '1234.56';
const bookingRoute = 'bookings';
const walletRoute = 'wallet';

async function startPaymentFixture(t) {
  if (guardedNeon) {
    const sandbox = await createTwoRoundSandbox(randomUUID());
    t.after(sandbox.close);
    return { db: sandbox.executor, owner: sandbox.accounts[0], podId: sandbox.pod.id };
  }

  const db = await startFixtureDatabase(t, {
    async initialize(pool) {
      for (const file of [
        'fixtures/bookingBaseline.v1.schema.sql',
        'fixtures/bookingBaseline.v1.seed.sql',
        '../migrations/20261210_paid_booking_refunds.sql',
        '../migrations/20261211_allow_wallet_refund_credits.sql',
        '../migrations/20261228_wallet_topup_requests.sql',
      ]) {
        await pool.query(readFileSync(path.join(__dirname, file), 'utf8'));
      }
    },
  });

  const applicationDb = require('../src/shared/db/db');
  t.mock.method(applicationDb, 'query', db.query.bind(db));
  t.mock.method(applicationDb, 'connect', db.connect.bind(db));
  const { rows: [owner] } = await db.query('SELECT id, user_id AS "userId" FROM customer_profiles ORDER BY id LIMIT 1');
  const { rows: [{ id: podId }] } = await db.query("INSERT INTO pods (name, status) VALUES ('Synthetic PayHere Pod', 'AVAILABLE') RETURNING id");
  await db.query('INSERT INTO wallets (customer_id, balance) VALUES ($1, 100000)', [owner.id]);
  return { db, owner, podId };
}

async function startCallbackServer(t, merchant) {
  const config = {
    PAYHERE_MERCHANT_ID: merchant.id,
    PAYHERE_MERCHANT_SECRET: merchant.mobile,
    PAYHERE_WEB_MERCHANT_SECRET: merchant.web,
    ACCESS_PASSCODE_ENCRYPTION_KEY: randomUUID(),
  };
  const previous = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const app = express();
  app.use('/api/bookings', require('../src/modules/booking/routes/bookingRoutes'));
    const { createWalletRouter } = require('../src/modules/payments/routes/walletRoutes');
    const { processVerifiedBookingNotification } = require('../src/modules/booking');
    app.use('/api/wallet', createWalletRouter({ processBookingNotification: processVerifiedBookingNotification }));
  app.use((error, _req, res, _next) => res.status(500).send(error.code || 'Fixture error'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api`;

  return async (route, orderId, overrides = {}) => {
    const body = {
      merchant_id: merchant.id,
      order_id: orderId,
      payhere_amount: price,
      payhere_currency: 'LKR',
      status_code: '2',
      payment_id: `receipt-${orderId}`,
      ...overrides,
    };
    if (body.md5sig === undefined) {
      const md5 = value => createHash('md5').update(value).digest('hex').toUpperCase();
      const secret = /^(WB|BW)-/.test(orderId) ? merchant.web : merchant.mobile;
      body.md5sig = md5(body.merchant_id + body.order_id + body.payhere_amount + body.payhere_currency
        + body.status_code + md5(secret));
    }
    const response = await fetch(`${base}/${route}/payhere/notify`, {
      method: 'POST',
      body: new URLSearchParams(body),
    });
    return [response.status, await response.text()];
  };
}

test('synthetic PayHere callbacks preserve booking settlement and wallet accounting', {
  skip: !guardedNeon && !pgBin,
}, async (t) => {
  const { db, owner, podId } = await startPaymentFixture(t);
  const settlement = require('../src/modules/payments/services/walletSettlement');
  const retrievalRows = new Map();
  t.mock.method(settlement, 'lookup', async orderId => {
    if (retrievalRows.has(orderId)) return retrievalRows.get(orderId);
    const {rows:[row]} = await db.query('SELECT amount FROM payments WHERE merchant_order_id=$1',[orderId]);
    return {order_id:orderId,payment_id:'receipt-'+orderId,status:'RECEIVED',amount:row.amount,currency:'LKR'};
  });
  const notify = await startCallbackServer(t, { id: randomUUID(), mobile: randomUUID(), web: randomUUID() });
  const { cancelPaidBooking } = require('../src/modules/booking/services/paidBookingCancellationService');

  let slotOffset = 0;
  async function bookingOrder({ expired = false, type = 'SOLO', holdOnly = false } = {}) {
    const { rows: [{ id }] } = await db.query(`INSERT INTO bookings
      (customer_id, pod_id, booking_type, start_time, end_time, hold_expires_at, total_amount)
      VALUES ($1, $2, $3, now() + ($6::integer * interval '1 day'), now() + ($6::integer * interval '1 day') + interval '1 hour',
        now() + ($4::integer * interval '1 minute'), $5) RETURNING id`,
    [owner.id, podId, type, expired ? -1 : 5, price, ++slotOffset]);
    if (holdOnly) return { id };
    const orderId = `BK-${randomUUID()}`;
    await db.query(`INSERT INTO payments
      (customer_id, booking_id, payment_type, amount, payment_gateway, merchant_order_id, status)
      VALUES ($1, $2, 'BOOKING', $3, 'PAYHERE', $4, 'PENDING')`, [owner.id, id, price, orderId]);
    return { id, orderId };
  }

  async function bookingState(orderId) {
    const { rows: [row] } = await db.query(`SELECT b.status, b.payment_status, b.hold_expires_at,
      p.status AS receipt, p.paid_at, p.gateway_transaction_id AS gateway_id, p.amount::text,
      bp.status AS pass, (bp.created_at = p.paid_at AND p.paid_at = b.updated_at) AS attributed,
      (SELECT count(*)::int FROM wallet_transactions w WHERE w.reference_id = b.id) AS ledger_count
      FROM payments p JOIN bookings b ON b.id = p.booking_id
      LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
      WHERE p.merchant_order_id = $1`, [orderId]);
    return row;
  }

  async function walletState() {
    const { rows: [row] } = await db.query(`SELECT w.balance::text, count(wt.id)::int AS ledger_count
      FROM wallets w LEFT JOIN wallet_transactions wt ON wt.wallet_id = w.id
      WHERE w.customer_id = $1 GROUP BY w.id`, [owner.id]);
    return row;
  }

  async function assertConfirmed(orderId) {
    const saved = await bookingState(orderId);
    assert.deepEqual({
      lifecycle: saved.status, payment: saved.payment_status, hold: saved.hold_expires_at,
      receipt: saved.receipt, gateway: saved.gateway_id, pass: saved.pass,
      attributed: saved.attributed, amount: saved.amount, ledgerEntries: saved.ledger_count,
    }, {
      lifecycle: 'CONFIRMED', payment: 'COMPLETED', hold: null,
      receipt: 'SUCCESS', gateway: `receipt-${orderId}`, pass: 'ACTIVE',
      attributed: true, amount: price, ledgerEntries: 0,
    });
    return saved;
  }

  if (!guardedNeon) await t.test('web booking settlement, duplicate callback and restricted future access', async () => {
    const { id } = await bookingOrder({ holdOnly:true });
    const { createCheckoutOrder } = require('../src/modules/booking/repositories/bookingPayhereRepository');
    const webId = require('../src/modules/payments/services/payhereService').generateOrderId('BW');
    const attempt = { bookingId:id, userId:owner.userId, orderId:webId, web:true, phone:'0000000000' };
    await assert.rejects(createCheckoutOrder({ ...attempt, phone:'bad' }), { statusCode:422 });
    const order = await createCheckoutOrder(attempt);
    assert.equal(order.amount, Number(price));
    await assert.rejects(createCheckoutOrder(attempt), { statusCode:409 });
    await assert.rejects(createCheckoutOrder({ ...attempt, web:false }), { statusCode:409 });
    assert.deepEqual(await notify(bookingRoute, webId), [200, 'OK']);
    assert.deepEqual(await notify(bookingRoute, webId), [200, 'OK']);
    await assertConfirmed(webId);
    const repository = require('../src/modules/booking/repositories/bookingRepository');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('CREATE ROLE fitpod_booking_v4 NOLOGIN');
      await client.query('GRANT SELECT ON bookings, pods, booking_participants, payments, booking_passcodes TO fitpod_booking_v4');
      await client.query('SET LOCAL ROLE fitpod_booking_v4');
      const scoped = t.mock.method(require('../src/shared/db/db'), 'query', client.query.bind(client));
      try {
        const booking = await repository.findBookingById(id, owner.id, true);
        assert.equal(booking.access_passcode, null);
        assert.equal(booking.viewer_payment_status, 'SUCCESS');
        await client.query('RESET ROLE');
        for (const table of ['bookings', 'booking_passcodes']) {
          const pass = table === 'booking_passcodes';
          await client.query(`UPDATE ${table} SET ${pass ? 'valid_from' : 'start_time'} = now()-interval '1 minute'
            WHERE ${pass ? 'booking_id' : 'id'} = $1`, [id]);
        }
        await client.query('SET LOCAL ROLE fitpod_booking_v4');
        const active = await repository.findBookingById(id,owner.id,true);
        assert.ok(/^\d{6}$/.test(active.access_passcode));
        assert.equal((await repository.findBookingById(id,owner.id)).access_passcode,null);
        assert.equal(await repository.findBookingById(id,randomUUID(),true),null);
      } finally { scoped.mock.restore(); }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  await t.test('a successful booking notification on the Wallet callback confirms the booking and is idempotent', async () => {
    const { orderId } = await bookingOrder();
    const wallet = await walletState();
    assert.deepEqual(await notify(walletRoute, orderId), [200, 'OK']);
    const first = await assertConfirmed(orderId);
    assert.deepEqual(await notify(walletRoute, orderId, { payment_id: 'duplicate-reference' }), [409, 'Verification unresolved']);
    assert.deepEqual(await bookingState(orderId), first);
    assert.deepEqual(await walletState(), wallet);
  });

  await t.test('concurrent notifications across the two endpoints settle only once', async () => {
    const { orderId } = await bookingOrder();
    const before = await walletState();
    assert.deepEqual(await Promise.all([notify(bookingRoute, orderId), notify(walletRoute, orderId)]), [[200, 'OK'], [200, 'OK']]);
    const settled = await assertConfirmed(orderId);
    assert.deepEqual(await notify(bookingRoute, orderId, { payment_id: 'later-reference' }), [409, 'Verification unresolved']);
    assert.deepEqual(await bookingState(orderId), settled);
    assert.deepEqual(await walletState(), before);
  });

  await t.test('both endpoints reject invalid signatures, wrong merchants, amounts and currencies', async () => {
    const { orderId } = await bookingOrder();
    const booking = await bookingState(orderId);
    const wallet = await walletState();
    for (const route of [walletRoute, bookingRoute]) {
      assert.deepEqual(await notify(route, orderId, { md5sig: 'invalid' }), [400, 'Invalid signature']);
      assert.deepEqual(await notify(route, orderId, { merchant_id: 'other-merchant' }), [400, 'Invalid signature']);
      assert.deepEqual(await notify(route, orderId, { payhere_amount: '1234.57' }), [400, 'Amount mismatch']);
      assert.deepEqual(await notify(route, orderId, { payhere_currency: 'USD' }), [400, 'Amount mismatch']);
    }
    assert.deepEqual(await bookingState(orderId), booking);
    assert.deepEqual(await walletState(), wallet);
  });

  await t.test('both Booking callbacks require matching independent capture evidence', async () => {
    const { orderId } = await bookingOrder();
    const opening = await bookingState(orderId);
    const balance = await walletState();
    for (const route of [walletRoute, bookingRoute]) {
      retrievalRows.set(orderId, null);
      assert.equal((await notify(route, orderId))[0], 503);
      for (const mismatch of [
        { payment_id: 'substituted' }, { order_id: 'BK-unrelated' },
        { status: 'CHARGEBACKED' }, { currency: 'USD' }, { amount: '1.00' },
      ]) {
        retrievalRows.set(orderId, { order_id: orderId, payment_id: 'receipt-' + orderId,
          status: 'RECEIVED', amount: price, currency: 'LKR', ...mismatch });
        assert.equal((await notify(route, orderId))[0], 409);
      }
      // The legacy fixture has no lifecycle review routine, so the gateway must retry.
      if (!guardedNeon) assert.equal((await notify(route, orderId, { status_code: '-3' }))[0], 503);
      assert.deepEqual(await bookingState(orderId), opening);
      assert.deepEqual(await walletState(), balance);
    }
    retrievalRows.delete(orderId);
    const recovered = await require('../src/modules/booking/services/bookingPayhereService').recoverCapture(orderId);
    assert.equal(recovered.outcome, 'paid');
    await assertConfirmed(orderId);

    const other = await bookingOrder();
    const otherOpening = await bookingState(other.orderId);
    retrievalRows.set(other.orderId, { order_id: other.orderId, payment_id: 'receipt-' + orderId,
      status: 'RECEIVED', amount: price, currency: 'LKR' });
    assert.equal((await notify(bookingRoute, other.orderId, { payment_id: 'receipt-' + orderId }))[0], 409);
    assert.deepEqual(await bookingState(other.orderId), otherOpening);
  });

  await t.test('a captured payment on an unavailable pod retains review without confirming', { skip: guardedNeon }, async () => {
    const { orderId } = await bookingOrder();
    const before = await walletState();
    await db.query("UPDATE pods SET status='MAINTENANCE' WHERE id=$1", [podId]);
    try {
      assert.deepEqual(await notify(bookingRoute, orderId), [200, 'OK']);
      const saved = await bookingState(orderId);
      assert.equal(saved.receipt, 'SUCCESS');
      assert.equal(saved.gateway_id, 'receipt-' + orderId);
      assert.equal(saved.payment_status, 'PENDING');
      assert.equal(saved.pass, null);
      assert.deepEqual(await walletState(), before);
    } finally {
      await db.query("UPDATE pods SET status='AVAILABLE' WHERE id=$1", [podId]);
    }
  });

  await t.test('pending and negative notifications leave bookings unpaid; late money is recorded without issuing a pass', async () => {
    for (const code of ['-1', '-2']) {
      const { id, orderId } = await bookingOrder();
      assert.deepEqual(await notify(walletRoute, orderId, { status_code: '0' }), [200, 'OK']);
      assert.equal((await bookingState(orderId)).receipt, 'PENDING');
      assert.deepEqual(await notify(walletRoute, orderId, { status_code: code }), [200, 'OK']);
      const failed = await bookingState(orderId);
      assert.equal(failed.receipt, 'FAILED');
      assert.equal(failed.payment_status, 'PENDING');
      assert.equal(failed.pass, null);
      await db.query("UPDATE bookings SET hold_expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
      assert.deepEqual(await notify(walletRoute, orderId), [200, 'OK']);
      const late = await bookingState(orderId);
      assert.equal(late.status, 'EXPIRED');
      assert.equal(late.receipt, 'SUCCESS');
      assert.equal(late.payment_status, 'PENDING');
      assert.equal(late.pass, null);
      assert.equal(late.attributed, null);
      assert.equal(late.ledger_count, 0);
      assert.ok(late.paid_at);
    }
  });

  await t.test('an expired order and a historical group without consent cannot be confirmed through Wallet', async () => {
    const expired = await bookingOrder({ expired: true });
    const group = await bookingOrder({ type: 'SHARED' });
    await db.query("INSERT INTO booking_participants (booking_id, customer_id, split_amount, status) VALUES ($1, $2, $3, 'PENDING')",
      [group.id, owner.id, price]);
    for (const [{ orderId }, expectedStatus] of [[expired, 'EXPIRED'], [group, 'PENDING']]) {
      assert.deepEqual(await notify(walletRoute, orderId), [200, 'OK']);
      const late = await bookingState(orderId);
      assert.equal(late.status, expectedStatus);
      assert.equal(late.payment_status, 'PENDING');
      assert.equal(late.receipt, 'SUCCESS');
      assert.equal(late.pass, null);
      assert.equal(late.ledger_count, 0);
    }
  });

  await t.test('an injected pass insertion failure rolls back booking and receipt updates', async () => {
    const { orderId } = await bookingOrder();
    const before = await bookingState(orderId);
    await db.query("ALTER TABLE booking_passcodes ADD CONSTRAINT payhere_fixture_block_new_pass CHECK (status <> 'ACTIVE') NOT VALID");
    try {
      assert.deepEqual(await notify(walletRoute, orderId), [500, '23514']);
      assert.deepEqual(await bookingState(orderId), before);
    } finally {
      await db.query('ALTER TABLE booking_passcodes DROP CONSTRAINT payhere_fixture_block_new_pass');
    }
    assert.deepEqual(await notify(walletRoute, orderId), [200, 'OK']);
    await assertConfirmed(orderId);
  });

  if (!guardedNeon) await t.test('card cancellation commits its refund obligation without a Wallet credit', async () => {
    const { id, orderId } = await bookingOrder();
    const before = await walletState();
    assert.deepEqual(await notify(walletRoute, orderId), [200, 'OK']);
    await assertConfirmed(orderId);
    const runtime = { mode: 'ISOLATED_DEVELOPMENT', executor: db };
    await assert.rejects(cancelPaidBooking(id, owner.userId, runtime), { statusCode: 503 });
    assert.equal((await bookingState(orderId)).status, 'CONFIRMED');

    await db.query('CREATE ROLE fitpod_booking_v4; CREATE ROLE fitpod_shared_runtime; CREATE ROLE fitpod_booking_refund_worker');
    await db.query(readFileSync(path.join(__dirname, '../database/proposals/booking_card_refunds.sql'), 'utf8'));
    await db.query(`GRANT SELECT ON bookings, pods, payments, booking_passcodes, customer_profiles,
      booking_participants, booking_settings, wallet_transactions, wallets, booking_payment_refunds TO fitpod_booking_v4;
      GRANT UPDATE(id) ON pods, booking_settings TO fitpod_booking_v4;
      GRANT UPDATE(status, cancelled_at, cancellation_reason, updated_at) ON bookings TO fitpod_booking_v4;
      GRANT UPDATE(status) ON booking_passcodes TO fitpod_booking_v4`);
    const scoped = { async connect() {
      const client = await db.connect();
      try {
        await client.query('SET SESSION AUTHORIZATION fitpod_booking_v4');
        return { query: client.query.bind(client), release: () => client.release(true) };
      } catch (error) {
        client.release(true);
        throw error;
      }
    } };
    runtime.executor = scoped;
    const first = await cancelPaidBooking(id, owner.userId, runtime);
    assert.equal(first.refund.amount, price);
    assert.equal(first.refund.destination, 'ORIGINAL_PAYMENT_METHOD');
    assert.equal(first.refund.status, 'REFUND_REQUESTED');
    assert.deepEqual(await cancelPaidBooking(id, owner.userId, runtime), { ...first, already_cancelled: true });
    assert.deepEqual(await walletState(), before);
    const cancelled = await bookingState(orderId);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(cancelled.pass, 'REVOKED');
    assert.equal(cancelled.receipt, 'SUCCESS');
    assert.equal(cancelled.ledger_count, 0);

    const workerDb = { query: async (...args) => {
      const client = await db.connect();
      try {
        await client.query('SET SESSION AUTHORIZATION fitpod_booking_refund_worker');
        return await client.query(...args);
      } finally { client.release(true); }
    } };
    await assert.rejects(workerDb.query('SELECT * FROM users'), { code: '42501' });
    await assert.rejects(workerDb.query('DELETE FROM booking_card_refunds'), { code: '42501' });
    await assert.rejects(workerDb.query('UPDATE wallets SET balance=99'), { code: '42501' });
    const { createBookingCardRefundWorker } = require('../src/modules/booking/services/bookingCardRefundWorker');
    let calls = 0;
    let status = 'RECEIVED';
    const gateway = {
      lookup: async row => ({ order_id: row.merchant_order_id, payment_id: row.gateway_transaction_id,
        currency: 'LKR', amount: price, status, payment_method: { method: 'VISA' } }),
      submit: async () => { calls += 1; throw new Error('Synthetic timeout'); },
    };
    const worker = createBookingCardRefundWorker({ db: workerDb, gateway });
    await Promise.all([worker.run(first.refund.id), worker.run(first.refund.id)]);
    assert.equal(calls, 1);
    assert.equal((await workerDb.query('SELECT review_required FROM booking_card_refunds WHERE payment_id=$1',
      [first.refund.id])).rows[0].review_required, true);
    assert.equal((await cancelPaidBooking(id, owner.userId, runtime)).refund.status, 'REFUND_PENDING');
    const restarted = createBookingCardRefundWorker({ db: workerDb, gateway });
    assert.equal(await restarted.run(first.refund.id), 'REVIEW');
    assert.equal(calls, 1);
    status = 'REFUNDED';
    assert.equal(await restarted.run(first.refund.id), 'REFUND_PROCESSED');
    assert.equal((await cancelPaidBooking(id, owner.userId, runtime)).refund.status, 'REFUND_PROCESSED');
    assert.deepEqual(await walletState(), before);
    assert.equal((await bookingState(orderId)).pass, 'REVOKED');
    await assert.rejects(workerDb.query(
      "UPDATE booking_card_refunds SET state='REFUND_REQUESTED',submitted_at=NULL WHERE payment_id=$1",
      [first.refund.id]), { code: '23514' });

    const next = await bookingOrder();
    assert.deepEqual(await notify(bookingRoute, next.orderId), [200, 'OK']);
    const second = await cancelPaidBooking(next.id, owner.userId, runtime);
    const mismatch = createBookingCardRefundWorker({ db: workerDb, gateway: {
      ...gateway,
      lookup: async row => ({ ...await gateway.lookup(row), status: 'RECEIVED', amount: '123.45' }),
    } });
    assert.equal(await mismatch.run(second.refund.id), 'REVIEW');
    assert.equal(calls, 1);
    assert.equal((await cancelPaidBooking(next.id, owner.userId, runtime)).refund.status, 'REFUND_REQUESTED');

    status = 'RECEIVED';
    const failedWorker = createBookingCardRefundWorker({ db: workerDb, gateway: {
      ...gateway,
      submit: async () => { status = 'REFUND FAILED'; return { status: -1 }; },
    } });
    assert.equal(await failedWorker.run(second.refund.id), 'REFUND_FAILED');
    assert.equal((await cancelPaidBooking(next.id, owner.userId, runtime)).refund.status, 'REFUND_FAILED');

    for (const duplicate of [false, true]) {
      const another = await bookingOrder();
      assert.deepEqual(await notify(bookingRoute, another.orderId), [200, 'OK']);
      const refund = await cancelPaidBooking(another.id, owner.userId, runtime);
      status = 'RECEIVED';
      const colliding = createBookingCardRefundWorker({ db: workerDb, gateway: {
        ...gateway,
        submit: async () => { status = 'REFUNDED'; return { status: 1, data: '12345' }; },
      } });
      assert.equal(await colliding.run(refund.refund.id), duplicate ? 'REVIEW' : 'REFUND_PROCESSED');
      if (duplicate) {
        assert.equal(await colliding.run(refund.refund.id), 'REVIEW');
        const { rows: [blocked] } = await workerDb.query(
          'SELECT state, review_required, reference_conflict FROM booking_card_refunds WHERE payment_id=$1',
          [refund.refund.id]);
        assert.deepEqual(blocked, { state: 'REFUND_PENDING', review_required: true, reference_conflict: true });
      }
    }
    assert.deepEqual(await walletState(), before);
  });

  if (!guardedNeon) await t.test('group debit, exact balance, replay, participant refund and isolation', async () => {
    const { debitGroupBookingWallets } = require('../src/modules/payments/repositories/walletRepository');
    const { splitGroupTotal } = require('../src/shared/money/groupBookingMoney');
    const repository = require('../src/modules/booking/repositories/bookingRepository');
    const { rows: [member] } = await db.query("SELECT id FROM customer_profiles WHERE id <> $1 LIMIT 1", [owner.id]);
    await db.query("INSERT INTO wallets (customer_id,balance) VALUES ($1,50.00)", [member.id]);
    const { rows: [{ id }] } = await db.query(`INSERT INTO bookings
      (customer_id,pod_id,booking_type,start_time,end_time,total_amount)
      VALUES ($1,$2,'SHARED',now()+interval '2 days',now()+interval '49 hours',100.01) RETURNING id`, [owner.id,podId]);
    const charges = splitGroupTotal(10001,owner.id,[member.id]).map(c => ({ ...c, authorizedCents:c.amountCents }));
    const before = await walletState();
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await debitGroupBookingWallets(client,{bookingId:id, charges});
      await debitGroupBookingWallets(client,{bookingId:id, charges});
      await client.query("INSERT INTO booking_participants(booking_id,customer_id,status,split_amount) VALUES ($1,$2,'PAID',50.01),($1,$3,'PAID',50)",[id,owner.id,member.id]);
      await client.query("UPDATE bookings SET status='CONFIRMED',payment_status='COMPLETED' WHERE id=$1",[id]);
      await client.query("INSERT INTO booking_passcodes(booking_id,passcode_hash,status,valid_from,valid_until) SELECT id,$2,'ACTIVE',start_time,end_time FROM bookings WHERE id=$1",[id,randomUUID()]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
    const balance = async () => Number((await db.query('SELECT balance FROM wallets WHERE customer_id=$1',[member.id])).rows[0].balance);
    assert.equal(await balance(),0);
    const group = await repository.getGroupBookingDetails(id,member.id);
    assert.equal(Number(group.group_paid),100.01);
    const runtime = { mode:'ISOLATED_DEVELOPMENT',executor:db };
    await cancelPaidBooking(id,owner.userId,runtime);
    assert.equal((await cancelPaidBooking(id,owner.userId,runtime)).already_cancelled,true);
    assert.equal(await balance(),50);
    assert.equal((await walletState()).balance,before.balance);
  });

  if (!guardedNeon) await t.test('top-up concurrent initiation, cancellation, delayed settlement and stable history', async () => {
    const repo = require('../src/modules/payments/repositories/walletRepository');
    const { historyPage } = require('../src/modules/payments/repositories/walletHistory');
    const request = { userId:owner.userId, amount:500, requestKey:randomUUID() };
    const create = (extra={}) => repo.createTopup({ ...request, orderId:'WB-'+randomUUID(), ...extra });
    const orders = await Promise.all(Array.from({length:8},()=>create()));
    assert.equal(new Set(orders.map(x=>x.orderId)).size,1);
    assert.equal(orders.filter(x=>!x.replayed).length,1);
    await assert.rejects(create({amount:501}), {statusCode:409});
    await assert.rejects(create({orderId:'WT-'+randomUUID()}), {statusCode:409});
    const id = orders[0].orderId;
    const before = await walletState();
    const pending = await historyPage(owner.userId,{kind:'topup',status:'pending',search:id});
    assert.equal(pending.transactions.length,1);
    assert.equal(pending.transactions[0].posted,false);
    await notify(walletRoute,id,{payhere_amount:'500.00',status_code:'0'});
    assert.deepEqual(await walletState(),before);
    await Promise.all([1,2].map(()=>notify(walletRoute,id,{payhere_amount:'500.00'})));
    const after = await walletState();
    assert.equal(Number(after.balance),Number(before.balance)+500);
    assert.equal(after.ledger_count,before.ledger_count+1);
    assert.equal((await create()).status,'paid');
    const cancelled = await create({requestKey:randomUUID()});
    await notify(walletRoute,cancelled.orderId,{payhere_amount:'500.00',status_code:'-1'});
    assert.equal((await repo.findTopupByOrderId(cancelled.orderId)).status,'cancelled');
    assert.deepEqual(await walletState(),after);
    await db.query(`INSERT INTO payments(customer_id,payment_type,amount,payment_gateway,merchant_order_id,status,created_at)
      SELECT $1,'TOPUP',5,'PAYHERE','history-fixture-'||n,'FAILED',now() FROM generate_series(1,205) n`,[owner.id]);
    const filter = {limit:'37',kind:'topup',status:'failed',search:'history-fixture-'};
    let cursor, ids=[];
    do {
      const page = await historyPage(owner.userId,{...filter,cursor});
      ids.push(...page.transactions.map(x=>x.id));
      cursor=page.nextCursor;
    } while(cursor);
    assert.equal(ids.length,205);
    assert.equal(new Set(ids).size,205);
    assert.equal((await historyPage(randomUUID(),filter)).transactions.length,0);
    assert.equal((await historyPage(owner.userId,{kind:'credit',search:id})).transactions.length,1);
    assert.equal((await historyPage(owner.userId,{kind:'refund'})).transactions.length>0,true);
  });

  await t.test('Wallet mobile and Web top-ups credit exact amounts once and reject invalid or failed notifications', async () => {
    async function topup(prefix) {
      const orderId = `${prefix}-${randomUUID()}`;
      await db.query(`INSERT INTO payments (customer_id, payment_type, amount, payment_gateway, merchant_order_id, status)
        VALUES ($1, 'TOPUP', $2, 'PAYHERE', $3, 'PENDING')`, [owner.id, price, orderId]);
      return orderId;
    }
    for (const prefix of ['WT', 'WB']) {
      const before = await walletState();
      const orderId = await topup(prefix);
      assert.deepEqual(await notify(walletRoute, orderId, { payhere_amount: '1234.57' }), [400, 'Amount mismatch']);
      assert.deepEqual(await notify(walletRoute, orderId, { payhere_currency: 'USD' }), [400, 'Amount mismatch']);
      assert.deepEqual(await walletState(), before);
      assert.deepEqual(await Promise.all([notify(walletRoute, orderId), notify(walletRoute, orderId)]), [[200, 'OK'], [200, 'OK']]);
      const { rows: [credit] } = await db.query(`SELECT count(*)::int AS entries, sum(wt.amount)::text AS amount,
        (w.balance - $2::numeric)::text AS credited
        FROM payments p JOIN wallet_transactions wt ON wt.payment_id = p.id AND wt.transaction_type = 'TOPUP'
        JOIN wallets w ON w.id = wt.wallet_id WHERE p.merchant_order_id = $1 AND p.status = 'SUCCESS'
        GROUP BY w.id`, [orderId, before.balance]);
      assert.deepEqual(credit, { entries: 1, amount: price, credited: price });
      const after = await walletState();
      assert.equal(after.ledger_count, before.ledger_count + 1);
      const failed = await topup(prefix);
      assert.deepEqual(await notify(walletRoute, failed, { status_code: '-1' }), [200, 'OK']);
      assert.equal((await db.query('SELECT status FROM payments WHERE merchant_order_id = $1', [failed])).rows[0].status, 'FAILED');
      assert.deepEqual(await walletState(), after);
    }
  });

  if (!guardedNeon) await t.test('two Simple LAN developers route concurrent orders to their own intake and reconcile exactly once', async t => {
    const { createCustomerApi } = require('../src/config/localCustomerApi');
    const { createIntake } = require('../scripts/sandbox-callback-intake.cjs');
    const { createWalletRouter } = require('../src/modules/payments/routes/walletRoutes');
    const { processVerifiedBookingNotification } = require('../src/modules/booking');
    const jwt = require('jsonwebtoken');
    const previous = { ...process.env };
    process.env.PAYHERE_SANDBOX = 'true';
    process.env.PAYHERE_NOTIFY_URL = 'https://stale-fixture.invalid/api/wallet/payhere/notify';
    process.env.JWT_SECRET = randomUUID();
    t.after(() => {
      for (const key of ['PAYHERE_SANDBOX', 'PAYHERE_NOTIFY_URL', 'JWT_SECRET']) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    });
    const listen = async app => {
      const server = app.listen(0, '127.0.0.1');
      t.after(() => new Promise(resolve => server.close(resolve)));
      await once(server, 'listening');
      return `http://127.0.0.1:${server.address().port}/api/wallet`;
    };
    const app = express();
    app.use(express.json());
    app.use('/api/wallet', createWalletRouter({ processBookingNotification: processVerifiedBookingNotification }));
    app.use('/api/bookings', require('../src/modules/booking/routes/bookingRoutes'));
    app.use(require('../src/shared/http/errorMiddleware'));
    const notifyUrlA = 'https://developer-a.ngrok-free.dev/api/wallet/payhere/notify';
    const notifyUrlB = 'https://developer-b.ngrok-free.app/api/wallet/payhere/notify';
    let firstNotifyUrl = notifyUrlA;
    const createDeveloper = getPayhereNotifyUrl => listen(createCustomerApi(app, {
      lan: true, simpleLan: true, simpleSubnet: ip => ip === '127.0.0.1', getPayhereNotifyUrl,
    }));
    const [base, secondBase] = await Promise.all([createDeveloper(() => firstNotifyUrl), createDeveloper(() => notifyUrlB)]);
    const intake = await listen(createIntake({ settle: true }));
    const secondIntake = await listen(createIntake({ settle: true }));
    const routes = new Map([[notifyUrlA, intake], [notifyUrlB, secondIntake]]);
    const token = jwt.sign({ userId: owner.userId, userType: 'CUSTOMER' }, process.env.JWT_SECRET);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const walletAmount = 1234;
    const submit = (body = { amount: walletAmount, requestKey: randomUUID() }) =>
      fetch(base + '/topups', { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal((await submit()).status, 400);
    await db.query("UPDATE customer_profiles SET phone='0770000000' WHERE id=$1", [owner.id]);
    const { rows: [second] } = await db.query(`UPDATE customer_profiles SET phone='0770000001'
      WHERE id=(SELECT id FROM customer_profiles WHERE id<>$1 ORDER BY id LIMIT 1)
      RETURNING id, user_id AS "userId"`, [owner.id]);
    const secondToken = jwt.sign({ userId: second.userId, userType: 'CUSTOMER' }, process.env.JWT_SECRET);
    const secondHeaders = { ...headers, Authorization: `Bearer ${secondToken}` };
    const { rows: [hold] } = await db.query(`INSERT INTO bookings
      (customer_id, pod_id, booking_type, start_time, end_time, hold_expires_at, total_amount)
      VALUES ($1, $2, 'SOLO', now() + interval '120 days', now() + interval '120 days 1 hour', now() + interval '5 minutes', $3)
      RETURNING id`, [second.id, podId, price]);
    const bookingUrl = secondBase.replace('/wallet', `/bookings/${hold.id}`);
    // Reject invalid Wallet requests independently of the phone check above.
    assert.equal((await submit({ amount: price, requestKey: randomUUID() })).status, 400);
    assert.equal((await submit({ amount: walletAmount })).status, 400);
    const [responses, bookingResponse] = await Promise.all([
      Promise.all([submit(), submit()]),
      fetch(bookingUrl + '/payhere', { method: 'POST', headers: secondHeaders, body: '{}' }),
    ]);
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201]);
    assert.equal(bookingResponse.status, 201);
    const { data: booking } = await bookingResponse.json();
    assert.equal(booking.notifyUrl, notifyUrlB);
    assert.equal(booking.amount, price);
    const [order, pending] = await Promise.all(responses.sort((a,b) => b.status - a.status).map(async r => (await r.json()).data));
    assert.equal(pending.orderId, order.orderId);
    assert.equal(pending.status, 'pending');
    assert.equal(order.sandbox, true);
    assert.equal(order.notifyUrl, notifyUrlA);
    assert.equal(order.amount, walletAmount.toFixed(2));
    const status = async id => (await (await fetch(base + '/topups/' + id, { headers })).json()).data;
    assert.equal((await status('pending')).orderId, order.orderId);
    assert.equal((await status(order.orderId)).newBalance, null);
    await t.test('top-up detail is owner scoped, session bound and read only',async()=>{
      const data=await status(order.orderId);
      assert.equal(data.creditConfirmed,false);
      assert.equal(data.verification,'pending');
      const {rows:[attempt]}=await db.query('SELECT topup_request_key FROM payments WHERE merchant_order_id=$1',[order.orderId]);
      assert.equal((await status(attempt.topup_request_key)).paymentId,data.paymentId);
      assert.equal((await fetch(secondBase+'/topups/'+attempt.topup_request_key,{headers:secondHeaders})).status,404);
      assert(!JSON.stringify(data).includes(attempt.topup_request_key));
      for(const expiresIn of [-30,60]){
        const value=jwt.sign({userId:owner.userId,userType:'CUSTOMER',jti:randomUUID()},process.env.JWT_SECRET,{expiresIn});
        if(expiresIn>0)await db.query("INSERT INTO revoked_auth_sessions VALUES($1,now()+interval '1 minute')",
          [createHash('sha256').update(value).digest('hex')]);
        assert.equal((await fetch(base+'/topups/'+order.orderId,{headers:{Authorization:'Bearer '+value}})).status,401);
      }
    });
    assert.equal((await fetch(secondBase + '/topups/' + order.orderId, { headers: secondHeaders })).status, 404);
    firstNotifyUrl = null;
    assert.equal((await submit()).status, 503);
    assert.equal((await status(order.orderId)).status, 'pending');
    const before = await walletState();
    const fields = { merchant_id: order.merchantId, order_id: order.orderId,
      payhere_amount: order.amount, payhere_currency: 'LKR', status_code: '2', payment_id: randomUUID() };
    retrievalRows.set(order.orderId,{order_id:order.orderId,payment_id:fields.payment_id,
      status:'RECEIVED',currency:'LKR',amount:order.amount});
    const send = url => fetch(url + '/payhere/notify', { method: 'POST', body: new URLSearchParams(fields) });
    assert.equal((await send(base)).status, 404);
    assert.equal((await send(intake)).status, 400);
    assert.deepEqual(await walletState(), before);
    const md5 = value => createHash('md5').update(value).digest('hex').toUpperCase();
    fields.md5sig = md5(order.merchantId + order.orderId + order.amount + 'LKR2' + md5(process.env.PAYHERE_MERCHANT_SECRET));
    const bookingFields = { ...fields, payhere_amount: booking.amount, order_id: booking.orderId, payment_id: `receipt-${booking.orderId}`,
      md5sig: md5(booking.merchantId + booking.orderId + booking.amount + 'LKR2' + md5(process.env.PAYHERE_MERCHANT_SECRET)) };
    assert.deepEqual((await Promise.all([
      send(routes.get(order.notifyUrl)), send(routes.get(order.notifyUrl)),
      fetch(routes.get(booking.notifyUrl) + '/payhere/notify', { method: 'POST', body: new URLSearchParams(bookingFields) }),
    ])).map(r => r.status), [200, 200, 200]);
    await assertConfirmed(booking.orderId);
    const paid = await status(order.orderId);
    assert.equal(paid.status, 'paid');
    assert.equal(paid.creditConfirmed,true);
    assert.equal(paid.verification,'credited');
    assert.equal((await db.query('SELECT payment_id FROM wallet_transactions WHERE id=$1',[paid.transactionId])).rows[0].payment_id,paid.paymentId);
    assert.equal(Math.round(paid.newBalance * 100), Math.round(Number(before.balance) * 100) + walletAmount * 100);
    assert.equal((await walletState()).ledger_count, before.ledger_count + 1);
    assert.equal(await status('pending'), null);
  });

  if (!guardedNeon) await t.test('Wallet retrieval, durable review and recovery', async t => {
    // Mirror deployed uniqueness and the review API in this disposable legacy fixture.
    await db.query(`CREATE UNIQUE INDEX fixture_gateway_identity ON payments(gateway_transaction_id);
      ALTER TABLE payments DROP CONSTRAINT payments_status_check,
        ADD CHECK(status IN ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED')),
        ADD COLUMN cancelled_at timestamptz;
      CREATE FUNCTION finish_unsuccessful_topup(ref text,cancelled boolean)
      RETURNS void LANGUAGE sql AS $$
        UPDATE payments SET status=CASE WHEN cancelled THEN 'CANCELLED' ELSE 'FAILED' END,
          cancelled_at=CASE WHEN cancelled THEN clock_timestamp() END
          WHERE merchant_order_id=ref AND payment_type='TOPUP' AND payment_gateway='PAYHERE' AND status='PENDING'
      $$;
      CREATE TABLE payhere_payment_review(payment_id uuid REFERENCES payments(id),event text,
        PRIMARY KEY(payment_id,event));
      CREATE FUNCTION record_payhere_payment_review(ref text,kind text,expected_amount numeric,reason text)
      RETURNS boolean LANGUAGE plpgsql AS $$
      DECLARE payment uuid;
      BEGIN
        SELECT id INTO payment FROM payments WHERE merchant_order_id=ref AND amount=expected_amount
          AND payment_type=kind AND payment_gateway='PAYHERE' FOR UPDATE;
        IF NOT FOUND OR reason NOT IN ('LATE_SUCCESS','CHARGEBACK') THEN RETURN false; END IF;
        INSERT INTO payhere_payment_review VALUES(payment,reason) ON CONFLICT DO NOTHING;
        RETURN true;
      END $$`);
    const {customerTopup}=require('../src/modules/payments/repositories/customerTopup');
    await t.test('customer view separates settlement, review and missing ledger',async()=>{
      const {rows:[row]}=await db.query(`INSERT INTO payments(customer_id,payment_type,amount,payment_gateway,merchant_order_id,status,paid_at,gateway_transaction_id)
        VALUES($1,'TOPUP',100,'PAYHERE','WT-261229-111AAA','SUCCESS',now(),'fixture-unposted') RETURNING merchant_order_id`,[owner.id]);
      const detail=()=>customerTopup(owner.userId,row.merchant_order_id);
      assert.equal((await detail()).creditConfirmed,false);
      await db.query(`CREATE VIEW admin_payment_evidence AS SELECT p.id payment_id,
        EXISTS(SELECT FROM payhere_payment_review r WHERE r.payment_id=p.id AND event='CHARGEBACK') chargeback,
        EXISTS(SELECT FROM payhere_payment_review r WHERE r.payment_id=p.id AND event='LATE_SUCCESS') late_success FROM payments p`);
      assert.equal((await detail()).verification,'awaiting_credit');
      const {historyPage}=require('../src/modules/payments/repositories/walletHistory');
      const history=await historyPage(owner.userId,{search:row.merchant_order_id});
      assert.equal(history.transactions[0].status,'pending');
      assert.equal(history.transactions[0].posted,false);
    });
    async function create() {
      const id='WT-'+randomUUID();
      await db.query(`INSERT INTO payments(customer_id,payment_type,amount,payment_gateway,merchant_order_id,status)
        VALUES($1,'TOPUP',$2,'PAYHERE',$3,'PENDING')`,[owner.id,price,id]);
      return id;
    }
    const state=async id=>(await db.query(`SELECT status,gateway_transaction_id AS ref,
        (SELECT count(*)::int FROM wallet_transactions WHERE payment_id=p.id) AS entries,
        (SELECT count(*)::int FROM payhere_payment_review WHERE payment_id=p.id) AS reviews
        FROM payments p WHERE merchant_order_id=$1`,[id])).rows[0];
    const send=(id,extra)=>notify(walletRoute,id,extra);
    const evidence=id=>({order_id:id,payment_id:'receipt-'+id,amount:price,currency:'LKR',status:'RECEIVED'});

    for (const code of ['-1','-2']) await t.test('late capture after '+code+' is reviewed once',async()=>{
      const before=await walletState(), id=await create();
      await send(id,{status_code:code});
      const prior=await customerTopup(owner.userId,id);
      assert.equal(prior.verification,code==='-1'?'cancelled':'failed');
      assert.equal(Boolean(prior.cancelledAt),code==='-1');
      retrievalRows.set(id,null);
      assert.equal((await send(id))[0],503);
      assert.equal((await state(id)).reviews,0);
      retrievalRows.set(id,evidence(id));
      assert.equal((await send(id))[0],200);
      assert.equal(await settlement.recover(id),'review');
      const reviewed=await customerTopup(owner.userId,id);
      assert.equal(reviewed.verification,'review');
      assert.equal(reviewed.creditConfirmed,false);
      assert.equal(reviewed.status,'pending');
      assert.deepEqual(await state(id),{status:code==='-1'?'CANCELLED':'FAILED',ref:null,entries:0,reviews:1});
      assert.deepEqual(await walletState(),before);
    });

    await t.test('invalid, unknown, mismatched, reversed and uncertain callbacks never credit',async()=>{
      const before=await walletState(), id=await create();
      for (const extra of [{merchant_id:'other'},{md5sig:'invalid'},{status_code:'99'}])
        assert.equal((await send(id,extra))[0],400);
      assert.equal((await send('WT-'+randomUUID()))[0],404);
      for (const extra of [{payment_id:''},{payment_id:'other'}])
        assert.equal((await send(id,extra))[0],409);
      for (const change of [{amount:99},{currency:'USD'},{order_id:'different'},{status:'REFUNDED'},
        {status:'REFUND_PENDING'},{status:'UNKNOWN'},{merchant_id:'different'}]) {
        retrievalRows.set(id,{...evidence(id),...change});
        assert.equal((await send(id))[0],409);
      }
      retrievalRows.set(id,{...evidence(id),status:'CHARGEBACKED'});
      assert.equal((await send(id))[0],200);
      assert.deepEqual(await state(id),{status:'PENDING',ref:null,entries:0,reviews:1});
      assert.deepEqual(await walletState(),before);
    });

    await t.test('rollback, fresh service recovery, callback race and duplicate identity',async()=>{
      const before=await walletState(), id=await create();
      await db.query(`ALTER TABLE wallet_transactions ADD CONSTRAINT fixture_failure
        CHECK(transaction_type<>'TOPUP') NOT VALID`);
      try { assert.equal((await send(id))[0],500); }
      finally { await db.query('ALTER TABLE wallet_transactions DROP CONSTRAINT fixture_failure'); }
      assert.deepEqual(await state(id),{status:'PENDING',ref:null,entries:0,reviews:0});
      assert.deepEqual(await walletState(),before);
      const path=require.resolve('../src/modules/payments/services/walletSettlement');
      const previousModule = require.cache[path];
      delete require.cache[path];
      const fresh=require(path);
      require.cache[path]=previousModule;
      fresh.lookup=settlement.lookup;
      const [result,callback]=await Promise.all([fresh.recover(id),send(id)]);
      assert.equal(result,'settled');
      assert.equal(callback[0],200);
      assert.equal((await send(id,{status_code:'-2'}))[0],200);
      assert.equal((await send(id,{payment_id:'conflict'}))[0],409);
      const other=await create(), ref=evidence(id).payment_id;
      retrievalRows.set(other,{...evidence(other),payment_id:ref});
      assert.notEqual((await send(other,{payment_id:ref}))[0],200);
      assert.deepEqual(await state(other),{status:'PENDING',ref:null,entries:0,reviews:0});
      assert.deepEqual(await state(id),{status:'SUCCESS',ref,entries:1,reviews:0});
      const after=await walletState();
      assert.equal(after.ledger_count,before.ledger_count+1);
      assert.equal(Number(after.balance),Number((Number(before.balance)+Number(price)).toFixed(2)));
    });
  });
});
