'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/shared/db/db');
const walletRepository = require('../src/modules/payments/repositories/walletRepository');
const { createWalletBalanceService } = require('../src/modules/payments/services/walletBalanceService');
const walletController = require('../src/modules/payments/controllers/walletController');
const express = require('express');
const { createChatbotRouter } = require('../src/modules/chatbot/routes/chatbotRoutes');
const { createChatbotAgeConfirmationService } = require('../src/modules/chatbot/services/chatbotAgeConfirmationService');
const { createChatbotService } = require('../src/modules/chatbot/services/chatbotService');

const CUSTOMER_ID = '123e4567-e89b-42d3-a456-426614174000';

test('read-only balance service preserves decimal precision and returns only balance and currency', async (t) => {
  let statement;
  let parameters;
  t.mock.method(pool, 'query', async (sql, params) => {
    statement = sql;
    parameters = params;
    return { rows: [{ balance: '250000000000000000000000000000.01' }] };
  });
  const service = createWalletBalanceService();

  const result = await service.getOwnWalletBalance(CUSTOMER_ID);

  assert.deepEqual(result, { balance: '250000000000000000000000000000.01', currency: 'LKR' });
  assert.deepEqual(parameters, [CUSTOMER_ID]);
  assert.match(statement, /^\s*SELECT\b/i);
  assert.match(statement, /w\.balance::text AS balance/);
  assert.match(statement, /cp\.user_id = \$1/);
  assert.doesNotMatch(statement, /\b(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i);
});

test('missing wallet returns exact zero without creating a wallet', async (t) => {
  let queryCount = 0;
  t.mock.method(pool, 'query', async (sql) => {
    queryCount += 1;
    assert.match(sql, /^\s*SELECT\b/i);
    return { rows: [] };
  });

  assert.deepEqual(await createWalletBalanceService().getOwnWalletBalance(CUSTOMER_ID),
    { balance: '0.00', currency: 'LKR' });
  assert.equal(queryCount, 1);
});

test('invalid identity, invalid balance and database failures never become zero', async (t) => {
  let calls = 0;
  const service = createWalletBalanceService({ repository: { getBalanceDecimal: async () => {
    calls += 1;
    return 'not-a-balance';
  } } });
  await assert.rejects(service.getOwnWalletBalance('not-a-uuid'), /verified customer identity/);
  assert.equal(calls, 0);
  await assert.rejects(service.getOwnWalletBalance(CUSTOMER_ID), /unavailable/);

  const failing = createWalletBalanceService({ repository: { getBalanceDecimal: async () => {
    throw new Error('database unavailable');
  } } });
  await assert.rejects(failing.getOwnWalletBalance(CUSTOMER_ID), /database unavailable/);
});

test('existing Wallet API keeps its response contract and numeric balance behavior', async (t) => {
  const walletId = '123e4567-e89b-42d3-a456-426614174001';
  const updatedAt = new Date('2026-12-25T12:00:00Z');
  t.mock.method(pool, 'query', async (sql) => ({
    rows: sql.includes('FROM wallets w')
      ? [{ id: walletId, updated_at: updatedAt, status: 'ACTIVE' }]
      : [{ id: CUSTOMER_ID, name: 'Synthetic Customer', email: 'synthetic@example.test' }],
  }));
  t.mock.method(walletRepository, 'getBalance', async (userId) => {
    assert.equal(userId, CUSTOMER_ID);
    return 2500;
  });
  let response;
  const res = { json: (body) => { response = body; return body; } };
  let nextError;

  await walletController.getWallet({ user: { id: CUSTOMER_ID } }, res, (error) => { nextError = error; });

  assert.equal(nextError, undefined);
  const { requestKey, ...wallet } = response.data;
  assert.equal(response.success, true);
  assert.match(requestKey, /^[a-f0-9-]{36}$/i);
  assert.deepEqual(wallet, { balance: 2500, walletId, updatedAt, status: 'ACTIVE', currency: 'LKR' });
});

test('chatbot age gate and verified customer identity scope wallet balance requests', async (t) => {
  let walletCalls = 0;
  let lookedUpCustomerId;
  let retrievalCalls = 0;
  const walletBalanceService = { getOwnWalletBalance: async (customerId) => {
    walletCalls += 1;
    lookedUpCustomerId = customerId;
    return { balance: '125.40', currency: 'LKR' };
  } };
  const service = createChatbotService({
    settingsRepository: { getPublicSettings: async () => ({ enabled: true, sign_in_guidance: 'Sign in first.' }) },
    knowledgeRepository: {
      getExactMatches: async () => { retrievalCalls += 1; return []; },
      searchPublished: async () => { retrievalCalls += 1; return []; },
    },
    walletBalanceService,
  });
  const age = createChatbotAgeConfirmationService();
  const app = express();
  app.use('/api/chatbot', createChatbotRouter({ service, ageConfirmationService: age,
    customerAuth: (req, res, next) => {
      if (req.headers.authorization === 'Bearer customer-a') req.user = { id: CUSTOMER_ID };
      else if (req.headers.authorization) return res.status(401).json({ success: false });
      return next();
    } }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve) => server.once('listening', resolve));
  const root = `http://127.0.0.1:${server.address().port}/api/chatbot/messages`;
  const request = ({ authorization, ageSessionId, extra = {} } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (authorization) headers.authorization = authorization;
    return fetch(root, { method: 'POST', headers,
      body: JSON.stringify({ question: 'What is my wallet balance?', ageSessionId, ...extra }) });
  };

  assert.equal((await request({ authorization: 'Bearer customer-a' })).status, 403);
  assert.equal(walletCalls, 0);
  const session = age.create({ customerId: CUSTOMER_ID });
  age.confirm({ sessionId: session.sessionId, customerId: CUSTOMER_ID, confirmed: true });
  assert.equal((await request({ authorization: 'Bearer customer-a', ageSessionId: session.sessionId,
    extra: { customerId: 'another-customer' } })).status, 400);
  assert.equal((await request({ authorization: 'Bearer customer-a', ageSessionId: session.sessionId })).status, 200);
  assert.equal(lookedUpCustomerId, CUSTOMER_ID);
  assert.equal(walletCalls, 1);
  assert.equal(retrievalCalls, 0);
  assert.equal((await request({ authorization: 'Bearer expired-or-invalid', ageSessionId: session.sessionId })).status, 401);
  assert.equal((await request({ authorization: 'Bearer staff', ageSessionId: session.sessionId })).status, 401);
  assert.equal(walletCalls, 1);

  const otherSession = age.create({ customerId: '223e4567-e89b-42d3-a456-426614174000' });
  age.confirm({ sessionId: otherSession.sessionId, customerId: '223e4567-e89b-42d3-a456-426614174000', confirmed: true });
  assert.equal((await request({ authorization: 'Bearer customer-a', ageSessionId: otherSession.sessionId })).status, 403);
  assert.equal(walletCalls, 1);

  const guestSession = age.create();
  age.confirm({ sessionId: guestSession.sessionId, confirmed: true });
  const guest = await request({ ageSessionId: guestSession.sessionId });
  assert.equal(guest.status, 200);
  assert.equal((await guest.json()).data.outcome, 'sign_in_required');
  assert.equal(walletCalls, 1);
});
