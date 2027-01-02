const test = require('node:test');
const assert = require('node:assert/strict');
const { debitGroupBookingWallets, getBalance, getTransactions, markTopupPaid } = require('../src/modules/payments/repositories/walletRepository');
const pool = require('../src/shared/db/db');
const { splitGroupTotal, toCents } = require('../src/shared/money/groupBookingMoney');
const { getFriendWalletEligibility } = require('../src/modules/booking/services/groupBookingService');
const { advanceGroupDeadline, recordGroupResponse } = require('../src/modules/booking/repositories/groupWalletWorkflowRepository');

const group = {
  bookingId: 'booking-a',
  charges: [
    { customerId: 'b', amountCents: 5001, authorizedCents: 5001 },
    { customerId: 'a', amountCents: 5000, authorizedCents: 5000 },
  ],
};

const makeClient = ({ balance = '60.00', previous = [], ledgerRows = 1 } = {}) => {
  const calls = [];
  return { calls, async query(sql, params) {
    calls.push([sql, params]);
    if (sql.startsWith('SELECT id FROM bookings')) return { rows: [{ id: 'booking-a' }] };
    if (sql.includes('FROM wallets WHERE')) return { rows: [{ id: 'wallet-a', customer_id: 'a', balance }, { id: 'wallet-b', customer_id: 'b', balance: '60.00' }] };
    if (sql.includes('FROM payments p')) return { rows: previous };
    if (sql.includes('UPDATE wallets')) return { rows: [{ balance: '10.00' }] };
    if (sql.includes('INSERT INTO payments')) return { rows: [{ id: params[0] + '-payment' }] };
    if (sql.includes('INSERT INTO wallet_transactions')) return { rowCount: ledgerRows };
    return { rows: [] };
  } };
};

test('exact decimal split allocates every cent and gives remainder cents to organizer first', () => {
  assert.deepEqual(splitGroupTotal(toCents('100.01'), 'b', ['d', 'a']), [
    { customerId: 'b', amountCents: 3334 }, { customerId: 'a', amountCents: 3334 }, { customerId: 'd', amountCents: 3333 },
  ]);
  assert.throws(() => toCents('1.001'));
});

test('wallet batch orders row locks and writes payment and deduction for each participant without committing', async () => {
  const client = makeClient();
  const results = await debitGroupBookingWallets(client, group);
  assert.match(client.calls[0][0], /FROM bookings .* FOR UPDATE/);
  assert.match(client.calls[1][0], /ORDER BY customer_id FOR UPDATE/);
  assert.match(client.calls[2][0], /CASE WHEN count\(\*\) = 1 THEN count\(\*\) FILTER/);
  assert.deepEqual(results.map(({ paymentId }) => paymentId), ['b-payment', 'a-payment']);
  const debits = client.calls.filter(([sql]) => sql.includes('UPDATE wallets'));
  assert.deepEqual(debits.map(([, params]) => params), [['wallet-b', '50.01'], ['wallet-a', '50.00']]);
  assert.equal(client.calls.filter(([sql]) => sql.includes('INSERT INTO wallet_transactions')).length, 2);
  assert.ok(client.calls.every(([sql]) => !/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)));
});

test('wallet batch refuses to report success when a deduction ledger insert affects no rows', async () => {
  const client = makeClient({ ledgerRows: 0 });
  await assert.rejects(debitGroupBookingWallets(client, group), /wallet deduction was not recorded/i);
  assert.equal(client.calls.filter(([sql]) => sql.includes('UPDATE wallets')).length, 1);
  assert.ok(client.calls.every(([sql]) => sql !== 'COMMIT'));
});

test('wallet batch checks all balances and charge limits before making deductions', async () => {
  const client = makeClient({ balance: '49.99' });
  await assert.rejects(debitGroupBookingWallets(client, group), { code: 'GROUP_INSUFFICIENT_FUNDS' });
  assert.equal(client.calls.length, 3);
  const limited = makeClient();
  const charges = [{ ...group.charges[0], authorizedCents: 5000 }, group.charges[1]];
  await assert.rejects(debitGroupBookingWallets(limited, { ...group, charges }), { code: 'GROUP_AUTHORIZATION' });
  assert.equal(limited.calls.length, 0);
});

test('matching payments and ledger entries replay, but partial settlement cannot post another batch', async () => {
  const previous = group.charges.map(({ customerId, amountCents }) => ({
    id: customerId + '-old', merchant_order_id: `GB-booking-a-${customerId}`, customer_id: customerId,
    amount: (amountCents / 100).toFixed(2), status: 'SUCCESS', payment_gateway: 'WALLET', ledger_count: '1',
  }));
  const replay = makeClient({ previous, balance: '0.00' });
  assert.equal((await debitGroupBookingWallets(replay, group))[0].paymentId, 'b-old');
  assert.equal(replay.calls.length, 3);
  const conflict = makeClient({ previous: previous.slice(1) });
  await assert.rejects(debitGroupBookingWallets(conflict, group), { code: 'GROUP_PAYMENT_CONFLICT' });
  assert.equal(conflict.calls.length, 3);
});

test('eligibility uses server quote and planned size and returns only accepted friend indicators', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const queries = [];
  const request = { userId: 'viewer', podId: id, durationId: id, startTime: '2030-01-01T08:00:00Z', participantCount: 3, amount: 1 };
  const dependencies = {
    repository: {
      getCustomerProfileId: async () => 'organizer',
      consumeGroupEligibilityQuota: async (organizer) => organizer === 'organizer',
      getGroupQuoteContext: async () => ({ pod: { capacity: 3 } }),
      listAcceptedBookingFriends: async () => [{ id: 'a', name: 'A', balance: 'private' }, { id: 'b', name: 'B' }],
    },
    wallets: { async getBookingWalletEligibility(ids, amount) { queries.push({ ids, amount }); return new Set(['b', 'stranger']); } },
    priceValidator: () => async () => ({ totalAmount: '100.01' }),
  };
  assert.deepEqual(await getFriendWalletEligibility(request, dependencies), [
    { id: 'a', name: 'A', available: false }, { id: 'b', name: 'B', available: true },
  ]);
  await getFriendWalletEligibility({ ...request, participantCount: 2 }, dependencies);
  assert.deepEqual(queries, [{ ids: ['a', 'b'], amount: 3334 }, { ids: ['a', 'b'], amount: 5001 }]);
  await assert.rejects(getFriendWalletEligibility({ ...request, participantCount: 4 }, dependencies), { statusCode: 400 });
  dependencies.repository.consumeGroupEligibilityQuota = async () => false;
  await assert.rejects(getFriendWalletEligibility(request, dependencies), { statusCode: 429 });
});

const workflowFixture = ({ now, accepted = true, phase = 'INVITING', unanswered = false }) => {
  const statements = [];
  const participants = [
    { id: 'owner-participant', customer_id: 'owner', status: 'ACCEPTED', split_amount: '50.00' },
    { id: 'friend-participant', customer_id: 'friend', status: accepted ? 'ACCEPTED' : 'PENDING', split_amount: '50.00' },
  ];
  if (unanswered) participants.push({ id: 'unanswered', customer_id: 'other-friend', status: 'PENDING', split_amount: '33.33' });
  const database = { connect: async () => ({
    async query(sql, params) {
      statements.push([sql, params]);
      if (sql.includes('FROM bookings b JOIN group_booking_workflows')) return { rows: [{
        phase, customer_id: 'owner', status: 'PENDING', payment_status: 'PENDING', original_total: '100.00',
        invitation_expires_at: '2030-01-01T08:05:00Z', confirmation_expires_at: '2030-01-01T08:10:00Z',
      }] };
      if (sql.includes('clock_timestamp() AS now')) return { rows: [{ now: new Date(now) }] };
      if (sql.includes('WITH unanswered')) for (const person of participants) if (person.status === 'PENDING') person.status = 'EXPIRED';
      if (sql.includes('FROM booking_participants p LEFT JOIN')) return { rows: participants };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  }) };
  return { database, statements };
};

test('deadline recovery retains the original confirmation ceiling and never charges wallets', async () => {
  for (const [now, accepted, phase, expected, unanswered] of [
    ['2030-01-01T08:04:00Z', true, 'INVITING', 'INVITING'],
    ['2030-01-01T08:07:00Z', true, 'INVITING', 'REVIEW', true],
    ['2030-01-01T08:07:00Z', true, 'INVITING', 'EXPIRED'],
    ['2030-01-01T08:10:00Z', true, 'REVIEW', 'EXPIRED'],
    ['2030-01-01T08:05:01Z', false, 'INVITING', 'CANCELLED'],
  ]) {
    const { database, statements } = workflowFixture({ now, accepted, phase, unanswered });
    assert.deepEqual(await advanceGroupDeadline('booking', database), { phase: expected });
    assert.ok(statements.every(([sql]) => !/UPDATE wallets|hold_expires_at\s*=/.test(sql)));
    assert.equal(statements.at(-1)[0], 'COMMIT');
  }
});

test('wallet balance and ledger history retain customer scoping and running balances', async (t) => {
  t.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('JOIN customer_profiles')) {
      assert.deepEqual(params, ['wallet-owner-user']);
      return { rows: [{ balance: '75.00' }] };
    }
    if (sql.includes('SELECT id FROM customer_profiles')) return { rows: [{ id: 'wallet-owner' }] };
    assert.match(sql, /WHERE w.customer_id = \$1/);
    assert.match(sql, /WHERE p.customer_id = \$1/);
    assert.match(sql, /p.merchant_order_id, 0::numeric/);
    assert.deepEqual(params, ['wallet-owner', 3]);
    return { rows: [
      { id: 'card-1', amount: '80.00', transaction_type: 'CARD_BOOKING', balance_after: '75.00' },
      { id: 'debit', amount: '25.00', transaction_type: 'DEDUCTION', balance_after: '75.00' },
      { id: 'credit', amount: '100.00', transaction_type: 'TOPUP', balance_after: '100.00' },
    ] };
  });
  assert.equal(await getBalance('wallet-owner-user'), 75);
  const history = await getTransactions('wallet-owner-user', 3);
  assert.deepEqual(history.map(({ type, amount, balanceAfter }) => ({ type, amount, balanceAfter })), [
    { type: 'debit', amount: 80, balanceAfter: 75 },
    { type: 'debit', amount: 25, balanceAfter: 75 },
    { type: 'credit', amount: 100, balanceAfter: 100 },
  ]);
});

test('early rejection or organizer removal updates the estimate without settling or extending', async () => {
  for (const response of ['DECLINED', 'ORGANIZER_CANCELLED']) {
    const { database, statements } = workflowFixture({ now: '2030-01-01T08:02:00Z', accepted: false });
    const actorId = response === 'DECLINED' ? 'friend' : 'owner';
    assert.deepEqual(await recordGroupResponse({ bookingId: 'booking', customerId: 'friend', actorId, response }, database),
      { responded: true, requiresReview: true });
    assert.ok(statements.some(([sql, params]) => sql.includes('SET split_amount') && params[0] === 'owner-participant' && params[1] === '100.00'));
    assert.ok(statements.every(([sql]) => !/UPDATE wallets|hold_expires_at\s*=/.test(sql)));
  }
});

test('standalone top-up still credits and logs once when the gateway callback repeats', async (t) => {
  let processed = false;
  const statements = [];
  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      const statement = sql.trim();
      statements.push(statement);
      if (statement.startsWith('SELECT id,customer_id,status')) return { rows: [{
        id:'topup-payment',customer_id:'a',amount:'100.00',status:processed?'SUCCESS':'PENDING',
        gateway_transaction_id:processed?'ref':null,paid_at:processed?new Date():null }] };
      if (statement.startsWith('SELECT w.customer_id')) return { rows: processed ?
        [{customer_id:'a',amount:'100.00',transaction_type:'TOPUP'}] : [] };
      if (statement.startsWith('UPDATE payments')) {
        if (processed) return { rowCount: 0, rows: [] };
        processed = true;
        return { rowCount: 1, rows: [{ id: 'topup-payment', customer_id: 'a', amount: '100.00' }] };
      }
      if (statement.startsWith('INSERT INTO wallets')) return { rows: [{ id: 'wallet-a' }] };
      return { rows: [] };
    },
    release() {},
  }));
  const receipt = {orderId:'topup',paymentId:'ref',amount:100,currency:'LKR',
    expected:{paymentRowId:'topup-payment',customerId:'a',amount:100,status:'pending',orderId:'topup'}};
  assert.deepEqual(await markTopupPaid(receipt), { credited: true });
  assert.deepEqual(await markTopupPaid(receipt), { credited: false, duplicate:true });
  assert.equal(statements.filter((sql) => sql.startsWith('INSERT INTO wallets')).length, 1);
  assert.equal(statements.filter((sql) => sql.startsWith('INSERT INTO wallet_transactions')).length, 1);
  assert.equal(statements.at(-1), 'ROLLBACK');
});
