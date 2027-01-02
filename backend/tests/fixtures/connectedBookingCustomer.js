'use strict';

const assert = require('node:assert/strict');
const { AsyncLocalStorage } = require('node:async_hooks');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const express = require('express');
const { chrome } = require('./walletBrowser');

module.exports = async function connectedBookingCustomer(t, { owner, pool, connect, podId }) {
  const users = [
    { id: '10000000-0000-4000-8000-000000000003', email: 'baseline-c@fitpod.test' },
    { id: '10000000-0000-4000-8000-000000000002', email: 'baseline-b@fitpod.test' },
    { id: '10000000-0000-4000-8000-000000000001', email: 'baseline-a@fitpod.test' },
  ];
  const password = randomBytes(24).toString('hex');
  const hash = await require('bcryptjs').hash(password, 10);
  await owner.query(`ALTER TABLE customer_profiles ADD COLUMN IF NOT EXISTS date_of_birth date;
    CREATE TABLE IF NOT EXISTS user_auth_providers (user_id uuid NOT NULL, provider text NOT NULL, direct_issuer text);
    GRANT SELECT ON users, customer_profiles, wallets, payments, bookings, wallet_transactions,
      revoked_auth_sessions, user_auth_providers TO fitpod_shared_runtime;
    GRANT SELECT ON revoked_auth_sessions TO fitpod_booking_v4;
    GRANT SELECT(valid_from,valid_until) ON booking_passcodes TO fitpod_booking_v4`);
  await owner.query('UPDATE users SET password_hash=$1 WHERE id=ANY($2::uuid[])', [hash, users.map(user => user.id)]);
  await owner.query(`CREATE ROLE fitpod_booking_refund_worker NOLOGIN;
    GRANT SELECT, INSERT, UPDATE ON group_booking_eligibility_limits TO fitpod_booking_v4`);
  await owner.query(`INSERT INTO customer_friend_requests(sender_customer_id,receiver_customer_id,status)
      VALUES($1,$2,'ACCEPTED')`,
    [users[0].id, users[1].id]);
  await owner.query("UPDATE customer_profiles SET phone='0710000000' WHERE user_id=$1", [users[0].id]);
  await owner.query(readFileSync(join(__dirname,'../../database/proposals/booking_card_refunds.sql'),'utf8'));
  const settings = {
    PAYHERE_SANDBOX: 'true', PAYHERE_MERCHANT_ID: '1234567',
    PAYHERE_MERCHANT_SECRET: randomUUID(), PAYHERE_WEB_MERCHANT_SECRET: randomUUID(),
    PUBLIC_BASE_URL: 'https://localhost',
    JWT_SECRET: randomBytes(48).toString('hex'),
    JWT_EXPIRES_IN: '10m',
    ACCESS_PASSCODE_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  };
  const previous = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  Object.assign(process.env, settings);

  // Separate the shared identity/Wallet reads from the Booking writer. Connections
  // remain under their fixture roles. Route and response implementations are real.
  const scopes = new AsyncLocalStorage();
  const closing = [];
  async function openRole(role) {
    const db = await connect('postgres');
    try {
      assert(['fitpod_shared_runtime','fitpod_booking_v4','fitpod_booking_refund_worker'].includes(role));
      await db.query('SET SESSION AUTHORIZATION ' + role);
      return { query: db.query.bind(db), release: () => { closing.push(db.end()); } };
    } catch (error) {
      await db.end();
      throw error;
    }
  }
  const identityPool = { connect: () => openRole('fitpod_shared_runtime') };
  const sharedPool = require('../../src/shared/db/db');
  // pg.Pool.query uses the callback form of connect. The fixture's async
  // connect mock cannot service that callback, so scope both entry points.
  const sharedConnect = t.mock.method(sharedPool, 'connect', identityPool.connect);
  const sharedRead = t.mock.method(sharedPool, 'query', async (...args) => {
    const db = await identityPool.connect();
    try { return await db.query(...args); } finally { db.release(); }
  });
  const connector = t.mock.method(pool, 'connect', () => openRole(
    scopes.getStore() ? 'fitpod_shared_runtime' : 'fitpod_booking_v4'));
  const reader = t.mock.method(pool, 'query', async (...args) => {
    const db = await pool.connect();
    try { return await db.query(...args); } finally { db.release(); }
  });
  // Read the public pod catalogue using the fixture's existing scoped Booking grant.
  const podRepository = require('../../src/modules/booking/repositories/podRepository');
  const podRead = t.mock.method(podRepository, 'getAllPods', podRepository.createPodRepository(pool).getAllPods);
  const repository = require('../../src/modules/booking/repositories/bookingRepository');
  const createHold = repository.createBookingHold;
  const holdHook = t.mock.method(repository, 'createBookingHold',
    args => createHold(args, pool, { identityPool }));
  const cards = require('../../src/modules/booking/repositories/bookingPayhereRepository');
  const createCheckout = cards.createCheckoutOrder;
  const checkoutHook = t.mock.method(cards, 'createCheckoutOrder', args => createCheckout(args, { identityPool }));
  const restricted = await openRole('fitpod_booking_v4');
  try {
    await assert.rejects(restricted.query('SELECT passcode_ciphertext FROM booking_passcodes'), { code: '42501' });
  } finally { restricted.release(); }
  const app = express();
  const responseLog = [];
  let loginRequests = 0;
  let capture;
  const lookup = t.mock.method(require('../../src/modules/payments/services/walletSettlement'), 'lookup',
    async order => capture?.order_id === order ? capture : null);
  let dropWalletResponse = true;
  const web = resolve(__dirname, '../../../web-app/dist');
  app.locals.customerAuthOnly = true;
  app.locals.groupBooking = { creationEnabled: true, executor: pool };
  app.locals.paidBookingCancellation = { mode: 'ISOLATED_DEVELOPMENT', executor: pool };
  app.use((req, res, next) => {
    res.set('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'");
    if (req.path.startsWith('/api/')) {
      const path = req.path;
      if (req.method === 'POST' && path === '/api/auth/login') loginRequests += 1;
      res.on('finish', () => responseLog.push([req.method, path, res.statusCode]));
      if (req.method === 'GET' && /^\/api\/bookings\/[a-f0-9-]{36}$/.test(path)) {
        const respond = res.json.bind(res);
        res.json = result => {
          for (const field of ['access_passcode','passcode_ciphertext','passcode_iv','passcode_auth_tag','passcode_hash']) {
            assert(!Object.hasOwn(result?.data || {}, field));
          }
          return respond(result);
        };
      }
      if (req.method === 'POST' && path.endsWith('/pay-wallet') && dropWalletResponse) {
        const respond = res.json.bind(res);
        res.json = data => {
          if (res.statusCode >= 200 && res.statusCode < 300 && data?.success === true) {
            dropWalletResponse = false;
            return res.status(504).end();
          }
          return respond(data);
        };
      }
      const shared = /^\/api\/(auth|wallet)(\/|$)/.test(req.path);
      if (req.method !== 'GET' && !(req.method === 'POST' &&
        (/^\/api\/auth\/(login|logout)$/.test(req.path) ||
         /^\/api\/bookings(?:\/[0-9a-f-]+\/(?:pay-wallet|cancel-paid|payhere)|\/payhere\/notify)?$/.test(req.path) ||
         /^\/api\/group-bookings(?:\/friends\/eligibility|\/[0-9a-f-]+\/invitations\/respond)?$/.test(req.path)))) {
        return res.sendStatus(405);
      }
      return scopes.run(shared, next);
    }
    return next();
  });
  app.use(express.json());
  app.use('/api/auth', require('../../src/modules/customer-identity/routes/authRoutes'));
  app.use('/api/bookings', require('../../src/modules/booking/routes/bookingRoutes'));
  app.use('/api/group-bookings', require('../../src/modules/booking/routes/groupBookingRoutes'));
  app.use('/api/wallet', require('../../src/modules/payments/routes/walletRoutes').createWalletRouter({}));
  app.get('/api/pods', require('../../src/modules/booking/controllers/podController').getAllPods);
  app.use('/api', (_req, res) => res.sendStatus(404));
  app.use(express.static(web));
  app.get(/.*/, (_req, res) => res.sendFile(join(web, 'index.html')));
  app.use((error, _req, res, _next) => {
    console.log('connected booking API', /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'request error',
      error.code === '42501' ? error.message.match(/permission denied for (?:table|function) [a-z_]+/)?.[0] : '');
    res.status(error.statusCode || 500).json({ success: false, message: 'Fixture request unavailable' });
  });
  const cert = join(process.env.LOCALAPPDATA, 'FitPod/local-https');
  const server = require('node:https').createServer({
    cert: readFileSync(join(cert, 'localhost.pem')), key: readFileSync(join(cert, 'localhost-key.pem')),
  }, app);
  const getState = async () => (await owner.query(`SELECT b.id,b.status,b.payment_status,b.total_amount::text amount,
      b.configuration_revision IS NOT NULL AS versioned,w.balance::text,
      (SELECT count(*)::int FROM payments p WHERE p.booking_id=b.id AND p.status='SUCCESS') AS payments,
      (SELECT count(*)::int FROM wallet_transactions wt WHERE wt.reference_id=b.id AND wt.transaction_type='DEDUCTION') AS debits,
      (SELECT count(*)::int FROM booking_passcodes bp WHERE bp.booking_id=b.id) AS passes
      ,(SELECT count(*)::int FROM booking_payment_refunds r JOIN payments pay ON pay.id=r.original_payment_id
        JOIN wallet_transactions credit ON credit.id=r.wallet_transaction_id
        WHERE r.booking_id=b.id AND r.customer_id=p.id AND pay.customer_id=p.id
          AND credit.wallet_id=w.id AND credit.transaction_type='CREDIT' AND credit.amount=b.total_amount) AS refunds
      ,(SELECT status FROM booking_passcodes WHERE booking_id=b.id) AS pass_status
      ,(SELECT count(*)::int FROM wallet_transactions wt JOIN payments pay ON pay.id=wt.payment_id
        WHERE pay.booking_id=b.id AND pay.customer_id=p.id AND wt.wallet_id=w.id
          AND wt.transaction_type='DEDUCTION' AND wt.amount=b.total_amount AND pay.amount=b.total_amount) AS linked
      FROM bookings b JOIN customer_profiles p ON p.id=b.customer_id JOIN wallets w ON w.customer_id=p.id
      WHERE p.user_id=$1 ORDER BY b.created_at DESC LIMIT 1`, [users[0].id])).rows[0];

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://localhost:' + server.address().port;
  try {
    const { rows: [opening] } = await owner.query(`SELECT w.balance::text FROM wallets w
      JOIN customer_profiles p ON p.id=w.customer_id WHERE p.user_id=$1`, [users[0].id]);
    await chrome(origin, password, async (run, resize) => {
      let stage = 'start';
      async function until(expression) {
        for (let i = 0; i < 160; i += 1) {
          if (await run(expression)) return;
          await new Promise(done => setTimeout(done, 100));
        }
        throw new Error('Connected Booking timed out at ' + stage);
      }
      const testSelector = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
      async function click(selector) {
        await until('Boolean(' + testSelector(selector) + ')');
        await run(testSelector(selector) + '.click()');
      }
      async function text(value) {
        await until('Boolean(document.body?.innerText.includes(' + JSON.stringify(value) + '))');
      }
      async function login(account) {
        await run("location.assign('/login')");
        await until("Boolean(document.querySelector('#login-password'))");
        assert.equal(await run(`(() => {
          const values = ${JSON.stringify([account.email, password])};
          for (const [i, selector] of ['#login-email','#login-password'].entries()) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(document.querySelector(selector), values[i]);
          }
          const form = document.querySelector('#login-password').form;
          const button = form.querySelector('button[type="submit"]');
          if (!form.checkValidity() || button.disabled) return false;
          button.click();
          return true;
        })()`), true, 'Connected login form must be valid and enabled');
        try {
          await until("Boolean(localStorage.getItem('fitpod_token')) && !location.pathname.includes('/login')");
        } catch (error) {
          const loginState = await run(`(() => {
            const alert = document.querySelector('[role="alert"]')?.textContent || '';
            const form = document.querySelector('#login-password')?.form;
            return {
              loginPage: location.pathname === '/login',
              sessionPresent: Boolean(localStorage.getItem('fitpod_token')),
              validForm: form?.checkValidity() ?? false,
              rejected: Boolean(alert),
              networkFailure: alert.includes('Cannot reach'),
              apiAttempts: performance.getEntriesByType('resource')
                .filter(entry => new URL(entry.name).pathname.endsWith('/api/auth/login'))
                .map(entry => ({ sameOrigin: new URL(entry.name).origin === location.origin,
                  responseStatus: entry.responseStatus ?? null })),
            };
          })()`);
          throw new Error('Connected login failed ' + JSON.stringify({ ...loginState, loginRequests }), { cause: error });
        }
      }
      try {
        await resize(1440);
        stage = 'customer login';
        await login(users[0]);
        async function selectSlot(days, group = false) {
          stage = 'pod and slot selection';
          const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Colombo'}).format(new Date(Date.now()+days*86400000));
          await run('location.assign(' + JSON.stringify('/customer/booking/new?date='+date+'&pod='+podId) + ')');
          await click('.nb-slots button:not(:disabled)');
          stage = 'duration selection';
          await click('.nb-length button:not(:disabled)');
          if (group) await click('.phone-types button:last-child');
          stage = 'review selection';
          await click('.nb-grid .nb-cta:not(:disabled)');
        }
        await selectSlot(1);
        stage = 'hold confirmation';
        await click('.nb-dialog button.nb-cta');
        await text('Continue to payment');
        const held = await getState();
        assert.equal(held.status, 'PENDING');
        assert(held.versioned && Number(held.amount) > 0);
        assert.equal(held.balance, opening.balance);
        assert.equal(held.payments + held.debits + held.passes, 0);
        assert(await run('document.body.innerText.includes(' +
          JSON.stringify(Number(held.amount).toLocaleString('en-LK')) + ')'));
        await click('.nb-dialog a[href$="/payment"]');
        stage = 'Wallet balance and payment';
        await until("Boolean(document.querySelector('.pay-action:not(:disabled)'))");
        await text(Number(opening.balance).toLocaleString('en-LK', { minimumFractionDigits: 2 }));
        await click('.pay-action:not(:disabled)');
        await text('Confirm Wallet payment');
        await click('dialog button.pay-action');
        await text('Booking confirmed');
        const paid = await getState();
        assert.equal(paid.id,held.id);
        assert.equal(paid.status,'CONFIRMED');
        assert.equal(paid.payment_status,'COMPLETED');
        assert.deepEqual([paid.payments,paid.debits,paid.passes],[1,1,1]);
        assert.deepEqual([paid.linked,paid.refunds,paid.pass_status],[1,0,'ACTIVE']);
        assert.equal(Math.round((Number(opening.balance)-Number(paid.balance))*100),Math.round(Number(held.amount)*100));

        stage = 'receipt after refresh';
        const receipt = '/customer/bookings/'+paid.id+'/receipt';
        await run('location.assign('+JSON.stringify(receipt)+')');
        await text('Amount paid');
        await run('location.reload()');
        await text('Amount paid');
        assert.deepEqual(await getState(),paid);

        stage = 'payment history';
        await run("location.assign('/wallet/history')");
        await text('Wallet booking');
        await click('.ph-entry summary');
        await text(paid.id);
        await click('.ph-entry a[href$="/receipt"]');
        await text('Amount paid');

        stage = 'eligible cancellation';
        await run('location.assign('+JSON.stringify('/customer/bookings/'+paid.id)+')');
        await click('button.bk-danger');
        await text('Confirm Cancellation');
        await click('dialog button.bk-danger.solid');
        await text('Refund completed');
        const refunded = await getState();
        assert.equal(refunded.status,'CANCELLED');
        assert.equal(refunded.balance,opening.balance);
        assert.deepEqual([refunded.payments,refunded.linked,refunded.debits,refunded.refunds,refunded.passes,refunded.pass_status],
          [1,1,1,1,1,'REVOKED']);
        await run('location.assign('+JSON.stringify(receipt)+')');
        await text('Credited to FitPod Wallet');
        await run("location.assign('/wallet/history')");
        await text('Booking refund');
        await text('Wallet booking');
        assert.deepEqual(await getState(),refunded);

        stage = 'foreign receipt';
        await run("localStorage.removeItem('fitpod_token');localStorage.removeItem('fitpod_user')");
        await login(users[1]);
        await run('location.assign('+JSON.stringify(receipt)+')');
        await text('Receipt unavailable');
        assert.equal(await run("document.body.innerText.includes('Amount paid')"),false);
        assert.deepEqual(await getState(),refunded);

        stage = 'expired owner session';
        await run("localStorage.removeItem('fitpod_token');localStorage.removeItem('fitpod_user')");
        process.env.JWT_EXPIRES_IN = '2s';
        await login(users[0]);
        await new Promise(done => setTimeout(done, 2300));
        await run('location.assign('+JSON.stringify(receipt)+')');
        await until("location.pathname === '/login' || Boolean(document.body?.innerText.includes('Receipt unavailable'))");
        assert.equal(await run("document.body.innerText.includes('Amount paid')"),false);
        assert.deepEqual(await getState(),refunded);
        stage = 'owner reauthentication';
        process.env.JWT_EXPIRES_IN = '10m';
        await login(users[0]);
        await run('location.assign('+JSON.stringify(receipt)+')');
        await text('Credited to FitPod Wallet');
        assert.deepEqual(await getState(),refunded);
        await require('./connectedBookingPayments')({
          run, click, text, until, login, selectSlot, users, owner, openRole, getState, origin, cert,
          setStage: value => { stage = value; }, setCapture: value => { capture = value; },
          responseLog, opening, createHash, randomUUID,
        });
      } catch (error) {
        console.log('connected Booking stage',stage);
        for (const [method, path, status] of responseLog.slice(-16)) {
          console.log('connected Booking HTTP',method,path.replace(/[a-f0-9-]{36}/g,'id'),status);
        }
        throw error;
      }
    }, { waitForWallet: false });
    assert(responseLog.some(([method,path,status]) => method==='POST' && path==='/api/auth/login' && status===200));
    assert(responseLog.filter(([method,path,status]) => method==='POST' && path.endsWith('/pay-wallet') && status===504).length===1);
    assert(responseLog.some(([method,path,status]) => method==='POST' && path.endsWith('/pay-wallet') && status===504));
    assert.equal(responseLog.filter(([method,path]) => method==='POST' && path.endsWith('/cancel-paid')).length,3);
    assert(responseLog.some(([,path,status]) => path.startsWith('/api/') && status===401));
    console.log('connected Booking Wallet walkthrough passed');
  } finally {
    const stopped = new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
    server.closeAllConnections();
    await stopped;
    await Promise.all(closing);
    holdHook.mock.restore();
    podRead.mock.restore();
    checkoutHook.mock.restore();
    lookup.mock.restore();
    reader.mock.restore();
    connector.mock.restore();
    sharedRead.mock.restore();
    sharedConnect.mock.restore();
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};
