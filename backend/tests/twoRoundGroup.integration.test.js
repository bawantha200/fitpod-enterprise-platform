const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createTwoRoundSandbox, createSandboxApp } = require('./twoRoundSandbox');
const { dispatchTwoRound, respondTwoRound } = require('../src/repositories/twoRoundGroupRepository');
const { assertReviewRendered, assertConfirmedHistoryRendered, assertAccessPassRendered } = require('../../customer-mobile/tests/helpers/groupBookingApiRender');

test('isolated authenticated two-round booking lifecycle', async (t) => {
  const password = randomUUID();
  const sandbox = await createTwoRoundSandbox(password);
  const { executor: db, accounts: [owner, first, second], pod } = sandbox;
  const server = createSandboxApp(db).listen(0, '127.0.0.1');
  try {
    if (!server.listening) await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
    const requestApi = async (account, route, body, code = 200) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${account.token}`, 'Content-Type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const result = await response.json();
      assert.equal(response.status, code, result.message);
      return result;
    };
    const api = async (...args) => (await requestApi(...args)).data;
    const { rows: [date] } = await db.query("SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') AS date");
    const durations = await api(owner, '/bookings/durations');
    const durationId = durations.find((value) => Number(value.durationMinutes ?? value.duration_minutes) === 60).id;
    await t.test('Expo Web preflight and sandbox login reach the migrated eligibility endpoint', async () => {
      const base = `http://127.0.0.1:${server.address().port}/api`;
      const origin = 'http://localhost:8081';
      for (const allowedOrigin of [origin, 'http://127.0.0.1:8081']) {
        const preflight = await fetch(`${base}/group-bookings/friends/eligibility`, {
          method: 'OPTIONS',
          headers: { Origin: allowedOrigin, 'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'authorization,content-type' },
        });
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get('access-control-allow-origin'), allowedOrigin);
        assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/i);
      }
      const unrelated = await fetch(`${base}/pods`, { headers: { Origin: 'https://example.test' } });
      assert.equal(unrelated.headers.get('access-control-allow-origin'), null);
      for (const route of ['/wallet', '/wallet/transactions']) {
        assert.equal((await fetch(`${base}${route}`, { headers: { Origin: origin } })).status, 401);
      }
      const login = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: owner.email, password }),
      });
      assert.equal(login.status, 200);
      assert.equal(login.headers.get('access-control-allow-origin'), origin);
      const { data } = await login.json();
      const viewer = { token: data.token };
      assert.equal((await api(viewer, '/group-bookings/capabilities')).twoRounds, true);
      const { slots } = await api(viewer, `/bookings/availability?date=${date.date}&podId=${pod.id}&durationId=${durationId}`);
      const preview = await fetch(`${base}/group-bookings/friends/eligibility`, {
        method: 'POST',
        headers: { Origin: origin, Authorization: `Bearer ${viewer.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ podId: pod.id, durationId, startTime: slots[0].startTime,
          participantCount: 2, selectedFriendIds: [first.id] }),
      });
      assert.equal(preview.status, 200);
      assert.equal(preview.headers.get('access-control-allow-origin'), origin);
      const { data: quote } = await preview.json();
      assert.equal(quote.friends.find(({ id }) => id === first.id).available, true);
      assert.equal(quote.organizerShareCents, Math.ceil(quote.totalCents / 2));
    });
    const makeRequest = async (friends) => {
      const { slots } = await api(owner, `/bookings/availability?date=${date.date}&podId=${pod.id}&durationId=${durationId}`);
      assert.ok(slots.length > 0);
      const request = { podId: pod.id, durationId, startTime: slots[0].startTime,
        inviteeCustomerProfileIds: friends.map((friend) => friend.id) };
      const quote = await api(owner, '/group-bookings/friends/eligibility', {
        ...request, participantCount: friends.length + 1, selectedFriendIds: request.inviteeCustomerProfileIds,
      });
      assert.ok(quote.friends.every((friend) => Object.keys(friend).sort().join(',') === 'available,id,name'));
      return { ...request, requestKey: quote.requestKey, amountCents: quote.organizerShareCents };
    };
    const create = async (friends) => {
      const request = await makeRequest(friends);
      return { id: (await api(owner, '/group-bookings', request, 201)).booking.id, request };
    };
    const detail = (account, id) => api(account, `/group-bookings/${id}`);
    const mobileClient = (account) => ({
      get: async (route) => ({ data: await requestApi(account, route) }),
    });
    const respond = async (account, id, round, response, code = 200, override) => {
      const current = await detail(account, id);
      return api(account, `/group-bookings/${id}/invitations/respond`, {
        round, response, amountCents: override ?? Math.round(Number(current.viewer.splitAmount) * 100),
      }, code);
    };
    const advance = async (id, minutesAfter) => {
      await db.query(`UPDATE group_booking_workflows SET
        invitation_expires_at = statement_timestamp() - make_interval(mins => $2),
        confirmation_expires_at = statement_timestamp() + make_interval(mins => CASE WHEN single_deadline THEN -$2::int ELSE 5 - $2::int END)
        WHERE booking_id = $1`, [id, minutesAfter]);
      await db.query(`UPDATE bookings b SET hold_expires_at = g.confirmation_expires_at
        FROM group_booking_workflows g WHERE b.id = g.booking_id AND b.id = $1`, [id]);
    };
    const payments = async (id) => (await db.query('SELECT customer_id, amount FROM payments WHERE booking_id = $1 ORDER BY customer_id', [id])).rows;
    const passCount = async (id) => (await db.query('SELECT count(*)::int AS n FROM booking_passcodes WHERE booking_id = $1', [id])).rows[0].n;
    const walletBalance = async (account) => {
      const { rows: [wallet] } = await db.query('SELECT balance FROM wallets WHERE customer_id = $1', [account.id]);
      const response = await api(account, '/wallet');
      assert.deepEqual(response, { balance: Number(wallet.balance), currency: 'LKR' });
      return response.balance;
    };
    const ledger = async (account) => (await api(account, '/wallet/transactions?limit=20')).transactions;
    const setBalance = (account, amount) => db.query('UPDATE wallets SET balance = $2 WHERE customer_id = $1', [account.id, amount]);
    const roundTwo = async () => {
      const { id } = await create([first, second]);
      await respond(first, id, 1, 'ACCEPTED');
      await respond(second, id, 1, 'DECLINED');
      const { workflow } = await detail(owner, id);
      assert.equal(workflow.phase, 'INVITING');
      assert.equal(workflow.round_number, 2);
      return id;
    };
    await t.test('normal routes use general feature switches and enforce active accounts and booking ownership', async () => {
      const jwt = require('jsonwebtoken');
      const { prepareGroupBookingRuntime } = require('../src/config/groupBookingRuntime');
      const app = require('../src/app');
      const env = { JWT_SECRET: process.env.JWT_SECRET };
      const { rows: [{ branch_id }] } = await db.query("SELECT current_setting('neon.branch_id', true) AS branch_id");
      env.DATABASE_NEON_BRANCH_ID = branch_id;
      const normal = app.listen(0, '127.0.0.1');
      try {
        if (!normal.listening) await new Promise((resolve, reject) => { normal.once('listening', resolve); normal.once('error', reject); });
        const base = `http://127.0.0.1:${normal.address().port}/api`;
        const http = (path, token, body) => fetch(`${base}${path}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        });
        const request = await makeRequest([first]);
        const off = await prepareGroupBookingRuntime(db, env);
        assert.deepEqual(off.schema, { ready: true, missing: [] });
        assert.equal(off.executor, null);
        app.locals.groupBooking = off;
        const login = await http('/auth/login', null, { email: owner.email, password });
        assert.equal(login.status, 200);
        const { data: { token } } = await login.json();
        assert.equal((await http('/group-bookings/capabilities')).status, 401);
        assert.equal((await (await http('/group-bookings/capabilities', token)).json()).data.twoRounds, false);
        assert.equal((await http('/group-bookings', token, request)).status, 503);
        for (const route of ['/wallet', '/wallet/transactions', '/bookings/my', '/group-bookings/invitations']) {
          assert.equal((await http(route, token)).status, 200);
        }
        const active = { ...env, GROUP_BOOKING_SETTLEMENT_ENABLED: 'true', GROUP_BOOKING_CREATION_ENABLED: 'true' };
        await assert.rejects(prepareGroupBookingRuntime(db, { ...active, DATABASE_NEON_BRANCH_ID: 'br-unmatched' }), /does not match/);
        app.locals.groupBooking = await prepareGroupBookingRuntime(db, active);
        for (const customerToken of [token, first.token, second.token]) {
          assert.equal((await (await http('/group-bookings/capabilities', customerToken)).json()).data.twoRounds, true);
        }
        assert.equal((await http('/group-bookings/friends', token)).status, 200);
        const { podId, startTime } = request;
        assert.equal((await http('/group-bookings/friends/eligibility', token,
          { podId, startTime, durationId, participantCount: 2, selectedFriendIds: [first.id] })).status, 200);
        const outsider = jwt.sign({ userId: randomUUID(), userType: 'CUSTOMER' }, process.env.JWT_SECRET);
        assert.equal((await http('/group-bookings/capabilities', outsider)).status, 403);
        assert.equal((await http('/group-bookings', outsider, request)).status, 403);
        assert.equal((await http('/group-bookings', token, { ...request, inviteeCustomerProfileIds: [randomUUID()] })).status, 403);
        const created = await http('/group-bookings', token, request);
        assert.equal(created.status, 201);
        const { data: { booking: { id } } } = await created.json();
        assert.equal((await http(`/group-bookings/${id}`, token)).status, 200);
        assert.equal((await http(`/group-bookings/${id}`, second.token)).status, 404);
        const invitations = await http('/group-bookings/invitations', first.token);
        assert.equal(invitations.status, 200);
        const requestForFriend = (await invitations.json()).data.find((row) => row.booking_id === id);
        assert.equal((await http(`/group-bookings/invitations/${requestForFriend.invitation_id}`, first.token)).status, 200);
        const draining = await prepareGroupBookingRuntime(db, { ...active, GROUP_BOOKING_CREATION_ENABLED: 'false' });
        assert.ok(draining.executor);
        app.locals.groupBooking = draining;
        assert.equal((await http('/group-bookings', token, request)).status, 503);
        const response = await http(`/group-bookings/${id}/invitations/respond`, first.token, { round: 1, response: 'DECLINED' });
        assert.equal(response.status, 200);
        assert.equal((await response.json()).data.phase, 'CANCELLED');
        assert.deepEqual(await payments(id), []);
      } finally {
        delete app.locals.groupBooking;
        await new Promise((resolve) => normal.close(resolve));
      }
    });
    await t.test('unanimous Round 01 settles once under duplicate creation and competing reservation', async () => {
      const accounts = [owner, first, second];
      const before = await Promise.all(accounts.map(walletBalance));
      assert.deepEqual(before, [100000, 100000, 100000]);
      for (const account of accounts) assert.deepEqual(await ledger(account), []);
      const { id, request } = await create([first, second]);
      assert.equal((await api(owner, '/group-bookings', request)).booking.id, id);
      await api(owner, '/group-bookings', { ...request, requestKey: randomUUID() }, 409);
      const detailOwner = await detail(owner, id);
      const detailFirst = await detail(first, id);
      assert.equal(detailOwner.viewer.deadline, detailFirst.viewer.deadline);
      assert.equal(detailOwner.workflow.confirmation_expires_at, detailOwner.viewer.deadline);
      assert.equal(detailOwner.hold_expires_at, detailOwner.viewer.deadline);
      await respond(owner, id, 1, 'ACCEPTED', 404);
      await respond(first, id, 1, 'ACCEPTED', 409, 1);
      await respond(first, id, 1, 'ACCEPTED');
      assert.deepEqual(await payments(id), []);
      assert.equal(await passCount(id), 0);
      assert.equal((await api(owner, `/bookings/${id}`)).access_passcode, null);
      assert.equal((await api(first, `/bookings/${id}`)).access_passcode, null);
      assert.deepEqual(await Promise.all(accounts.map(walletBalance)), before);
      assert.equal((await respond(second, id, 1, 'ACCEPTED')).phase, 'SETTLED');
      await dispatchTwoRound(db);
      const paid = await payments(id);
      assert.equal(paid.length, 3);
      const final = await detail(owner, id);
      assert.equal(final.status, 'CONFIRMED');
      assert.equal(final.payment_status, 'COMPLETED');
      assert.equal(await passCount(id), 1);
      const passViews = await Promise.all(accounts.map((account) => api(account, `/bookings/${id}`)));
      assert.ok(passViews.every((view) => /^\d{6}$/.test(view.access_passcode)
        && view.access_passcode === passViews[0].access_passcode
        && view.access_passcode_status === 'ACTIVE'
        && view.passcode_valid_from === final.start_time && view.passcode_valid_until === final.end_time
        && !Object.hasOwn(view, 'passcode_ciphertext') && !Object.hasOwn(view, 'passcode_iv') && !Object.hasOwn(view, 'passcode_auth_tag')));
      const after = await Promise.all(accounts.map(walletBalance));
      const shares = accounts.map((account) => Number(paid.find((row) => row.customer_id === account.id).amount));
      for (const [index, account] of accounts.entries()) {
        assert.equal(Math.round((before[index] - after[index]) * 100), Math.round(shares[index] * 100));
        const entries = await ledger(account);
        assert.equal(entries.length, 1);
        assert.equal(entries[0].bookingId, id);
        assert.equal(entries[0].amount, shares[index]);
        assert.equal(entries[0].balanceAfter, after[index]);
        assert.equal(entries[0].type, 'debit');
      }
      t.diagnostic(JSON.stringify({ walletApiStatus: 200, currency: 'LKR', order: ['organizer', 'friend-one', 'friend-two'], before, shares, after }));
      await api(owner, `/group-bookings/${id}/cancel`, {}, 409);
    });
    await t.test('reattaching authenticates against existing wallets and preserves settled balances and ledgers', async () => {
      const before = await Promise.all([owner, first, second].map(walletBalance));
      const beforeLedger = await ledger(owner);
      const attached = await createTwoRoundSandbox(undefined, { attach: sandbox.schema });
      const replacement = createSandboxApp(attached.executor).listen(0, '127.0.0.1');
      try {
        if (!replacement.listening) await new Promise((resolve, reject) => {
          replacement.once('listening', resolve);
          replacement.once('error', reject);
        });
        const base = `http://127.0.0.1:${replacement.address().port}/api`;
        const origin = 'http://localhost:8081';
        for (const [index, account] of [owner, first, second].entries()) {
          const login = await fetch(`${base}/auth/login`, {
            method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: account.email, password }),
          });
          assert.equal(login.status, 200);
          const { data } = await login.json();
          assert.equal(data.user.id, account.userId);
          const headers = { Origin: origin, Authorization: `Bearer ${data.token}` };
          const response = await fetch(`${base}/wallet`, { headers });
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('access-control-allow-origin'), origin);
          assert.deepEqual((await response.json()).data, { balance: before[index], currency: 'LKR' });
          if (index === 0) {
            const history = await fetch(`${base}/wallet/transactions?limit=20`, { headers });
            assert.equal(history.status, 200);
            assert.deepEqual((await history.json()).data.transactions, beforeLedger);
          }
        }
      } finally {
        await new Promise((resolve) => replacement.close(resolve));
        await attached.close();
      }
      assert.deepEqual(await Promise.all([owner, first, second].map(walletBalance)), before);
      assert.deepEqual(await ledger(owner), beforeLedger);
    });
    await t.test('zero balance returns real zero, blocks preview, creation and Round 01 acceptance, and still allows rejection', async () => {
      const { id } = await create([first]);
      const request = await makeRequest([first]);
      const priorBalance = await walletBalance(first);
      await setBalance(first, 0);
      try {
        assert.equal(await walletBalance(first), 0);
        const quote = await api(owner, '/group-bookings/friends/eligibility', {
          podId: request.podId, durationId: request.durationId, startTime: request.startTime, participantCount: 2, selectedFriendIds: [first.id],
        });
        assert.deepEqual(Object.keys(quote.friends.find((friend) => friend.id === first.id)).sort(), ['available', 'id', 'name']);
        assert.equal(quote.friends.find((friend) => friend.id === first.id).available, false);
        await api(owner, '/group-bookings', request, 409);
        const pending = await detail(first, id);
        assert.equal(pending.viewer.walletEligible, false);
        assert.equal(pending.viewer.actionable, true);
        await respond(first, id, 1, 'ACCEPTED', 409);
        assert.equal((await detail(first, id)).viewer.invitationStatus, 'PENDING');
        assert.equal((await respond(first, id, 1, 'DECLINED')).phase, 'CANCELLED');
        assert.deepEqual(await payments(id), []);
        assert.equal(await passCount(id), 0);
      } finally { await setBalance(first, priorBalance); }
    });
    await t.test('early rejection schedules two durable requests, requires fresh consent from both participants, and settles once', async () => {
      const { id } = await create([first, second]);
      const initial = await detail(owner, id);
      const countInHistory = async (account) => (await api(account, '/bookings/my')).bookings.filter((row) => row.id === id).length;
      assert.equal(await countInHistory(owner), 1);
      assert.equal(await countInHistory(second), 0);
      await api(second, `/bookings/${id}`, undefined, 404);
      await respond(first, id, 1, 'ACCEPTED');
      assert.equal(await countInHistory(first), 1);
      const priorBalance = await walletBalance(first);
      await setBalance(first, 0);
      try {
        await respond(second, id, 1, 'DECLINED');
        const snapshot = await detail(owner, id);
        assert.equal(snapshot.workflow.phase, 'INVITING');
        assert.equal(snapshot.workflow.round_number, 2);
        assert.equal(snapshot.viewer.deadline, initial.viewer.deadline);
        assert.equal(snapshot.hold_expires_at, initial.viewer.deadline);
        assert.equal(await countInHistory(first), 1);
        const firstBooking = await api(first, `/bookings/${id}`);
        assert.equal(firstBooking.access_passcode, null);
        assert.ok(Number(firstBooking.viewer_share) > 0);
        await Promise.all([dispatchTwoRound(db), dispatchTwoRound(db)]);
        assert.equal(snapshot.viewer.invitationStatus, 'PENDING');
        assert.equal(snapshot.viewer.actionable, true);
        const { rows } = await db.query(`SELECT p.customer_id, r.wallet_eligible_at_open FROM group_booking_round_two_requests r
          JOIN booking_participants p ON p.id = r.participant_id WHERE p.booking_id = $1`, [id]);
        assert.equal(rows.length, 2);
        assert.equal(rows.find((row) => row.customer_id === first.id).wallet_eligible_at_open, false);
        for (const account of [owner, first]) {
          const invitation = (await api(account, '/group-bookings/invitations')).find((row) => row.booking_id === id);
          assert.equal(invitation.group_round, 2);
          assert.equal(invitation.actionable, true);
          assert.equal(invitation.participant_count, 2);
          assert.equal(invitation.group_deadline, snapshot.viewer.deadline);
          const request = await api(account, `/group-bookings/invitations/${invitation.invitation_id}`);
          assert.equal(request.viewer.invitationId, invitation.invitation_id);
          assert.equal(request.viewer.actionable, true);
        }
        const friendRequest = await detail(first, id);
        assert.equal(friendRequest.viewer.walletEligible, false);
        assert.equal(friendRequest.viewer.deadline, snapshot.viewer.deadline);
        await respond(first, id, 2, 'ACCEPTED', 409);
        assert.equal(await passCount(id), 0);
      } finally { await setBalance(first, priorBalance); }
      assert.deepEqual(await payments(id), []);
      await respond(second, id, 2, 'ACCEPTED', 404);
      await respond(first, id, 1, 'ACCEPTED', 409);
      await respond(owner, id, 2, 'ACCEPTED', 409, Math.round(Number(initial.viewer.splitAmount) * 100));
      await Promise.all([owner, first].map((account) => assertReviewRendered(mobileClient(account), id, initial.viewer.deadline)));
      const expectedShares = new Map(await Promise.all([owner, first].map(async (account) => [account.id, Number((await detail(account, id)).viewer.splitAmount)])));
      await Promise.all([respond(owner, id, 2, 'ACCEPTED'), respond(first, id, 2, 'ACCEPTED')]);
      const paid = await payments(id);
      assert.equal(paid.length, 2);
      assert.ok(paid.every(({ customer_id, amount }) => Number(amount) === expectedShares.get(customer_id)));
      assert.equal((await detail(owner, id)).status, 'CONFIRMED');
      assert.equal(await passCount(id), 1);
      assert.equal(await countInHistory(first), 1);
      assert.equal(await countInHistory(owner), 1);
      assert.equal(await countInHistory(second), 0);
      const firstBooking = await api(first, `/bookings/${id}`);
      assert.equal(Number(firstBooking.viewer_share), expectedShares.get(first.id));
      assert.equal(firstBooking.viewer_payment_status, 'SUCCESS');
      const ownerBooking = await api(owner, `/bookings/${id}`);
      assert.ok(ownerBooking.access_passcode && firstBooking.access_passcode === ownerBooking.access_passcode);
      await api(second, `/bookings/${id}`, undefined, 404);
      await api(second, `/group-bookings/${id}`, undefined, 404);
      const declined = (await api(second, '/group-bookings/invitations')).find((row) => row.booking_id === id);
      await api(second, `/group-bookings/invitations/${declined.invitation_id}`, undefined, 404);
      await Promise.all([owner, first].map((account) => assertConfirmedHistoryRendered(mobileClient(account), id)));
      await Promise.all([owner, first].map((account) => assertAccessPassRendered(mobileClient(account), id, ownerBooking.access_passcode)));
      await respond(owner, id, 2, 'ACCEPTED', 409);
      const { rows } = await db.query("SELECT recipient_id FROM group_booking_events WHERE booking_id = $1 AND event_type = 'GROUP_UPDATED_INVITATION'", [id]);
      assert.deepEqual(rows.map(({ recipient_id }) => recipient_id).sort(), [owner.id, first.id].sort());
    });
    await t.test('declining immediately supersedes an unanswered invitation without extending the hold', async () => {
      const { id } = await create([first, second]);
      const original = (await detail(first, id)).viewer.deadline;
      await respond(second, id, 1, 'DECLINED');
      await respond(first, id, 1, 'ACCEPTED', 409);
      for (const account of [owner, first]) {
        const { workflow, viewer } = await detail(account, id);
        assert.equal(workflow.round_number, 2);
        assert.equal(viewer.actionable, true);
        assert.equal(viewer.invitationStatus, 'PENDING');
        assert.equal(viewer.deadline, original);
      }
      await api(first, `/group-bookings/${id}/cancel`, {}, 404);
      await api(owner, `/group-bookings/${id}/cancel`, {});
    });
    await t.test('deadline recovery cancels unanswered groups without extending the hold', async () => {
      const solo = (await create([first])).id;
      const partial = (await create([first, second])).id;
      await respond(first, partial, 1, 'ACCEPTED');
      await advance(solo, 1);
      await advance(partial, 1);
      await dispatchTwoRound(db);
      assert.equal((await detail(owner, solo)).status, 'CANCELLED');
      assert.equal((await detail(owner, partial)).status, 'CANCELLED');
      assert.equal((await detail(second, partial)).viewer.invitationStatus, 'EXPIRED');
      await respond(second, partial, 1, 'ACCEPTED', 409);
      assert.deepEqual(await payments(partial), []);
      assert.equal(await passCount(partial), 0);
    });
    await t.test('Round 02 rejection and missing approvals both cancel without another round', async () => {
      await db.query('DELETE FROM group_booking_eligibility_limits WHERE customer_id = $1', [owner.id]);
      for (const rejector of [owner, first]) {
        const rejected = await roundTwo();
        const start = (await detail(owner, rejected)).start_time;
        await respond(rejector, rejected, 2, 'DECLINED');
        assert.equal((await detail(owner, rejected)).status, 'CANCELLED');
        assert.equal(await passCount(rejected), 0);
        assert.deepEqual(await payments(rejected), []);
        const { slots } = await api(owner, `/bookings/availability?date=${date.date}&podId=${pod.id}&durationId=${durationId}`);
        assert.ok(slots.some(({ startTime }) => Date.parse(startTime) === Date.parse(start)));
        if (rejector === owner) {
          // A cancelled booking must be denied even if a stale pass exists in storage.
          await db.query(`INSERT INTO booking_passcodes
            (booking_id, passcode_hash, passcode_ciphertext, passcode_iv, passcode_auth_tag, valid_from, valid_until, status)
            SELECT $1, passcode_hash, passcode_ciphertext, passcode_iv, passcode_auth_tag, valid_from, valid_until, status
            FROM booking_passcodes LIMIT 1`, [rejected]);
          assert.equal(await passCount(rejected), 1);
          for (const account of [owner, first]) {
            const denied = await api(account, `/bookings/${rejected}`);
            assert.equal(denied.access_passcode, null);
            assert.equal(denied.passcode_valid_until, null);
          }
          await assertAccessPassRendered(mobileClient(first), rejected, null);
        }
      }
      for (const oneAccepted of [false, true]) {
        const expired = await roundTwo();
        if (oneAccepted) await respond(owner, expired, 2, 'ACCEPTED');
        await advance(expired, 6);
        await dispatchTwoRound(db);
        assert.equal((await detail(owner, expired)).status, 'CANCELLED');
        assert.deepEqual(await payments(expired), []);
      }
    });
    await t.test('only the organizer can remove a still-pending Round 01 invitation', async () => {
      const { id } = await create([first, second]);
      const { viewer } = await detail(second, id);
      const route = `/group-bookings/${id}/invitations/${viewer.invitationId}/cancel`;
      await respond(first, id, 1, 'ACCEPTED');
      await api(first, route, {}, 404);
      const accepted = await detail(first, id);
      await api(owner, `/group-bookings/${id}/invitations/${accepted.viewer.invitationId}/cancel`, {}, 409);
      assert.equal((await api(owner, route, {})).phase, 'INVITING');
      assert.ok((await detail(owner, id)).workflow.participants.some((person) => person.removed_reason === 'ORGANIZER_CANCELLED'));
      assert.equal((await detail(owner, id)).viewer.actionable, true);
      assert.equal((await detail(second, id)).viewer.actionable, false);
    });
    await t.test('balance loss before dispatch cancels without charges and cancellation cannot undo committed payment', async () => {
      const id = await roundTwo();
      await respond(first, id, 2, 'ACCEPTED');
      const accounts = [owner, first, second];
      const priorBalance = await walletBalance(first);
      await setBalance(first, 0);
      try {
        const balances = await Promise.all(accounts.map(walletBalance));
        const statements = await Promise.all(accounts.map(ledger));
        const quote = await detail(owner, id);
        const ready = await respondTwoRound({ bookingId: id, customerId: owner.id, round: 2, response: 'ACCEPTED',
          amountCents: Math.round(Number(quote.viewer.splitAmount) * 100) }, db);
        assert.equal(ready.ready, true);
        assert.deepEqual(await payments(id), []);
        await dispatchTwoRound(db);
        assert.equal((await detail(owner, id)).status, 'CANCELLED');
        assert.deepEqual(await payments(id), []);
        assert.equal(await passCount(id), 0);
        assert.equal((await api(owner, `/bookings/${id}`)).access_passcode, null);
        assert.deepEqual(await Promise.all(accounts.map(walletBalance)), balances);
        assert.deepEqual(await Promise.all(accounts.map(ledger)), statements);
      } finally { await setBalance(first, priorBalance); }
      const racing = await roundTwo();
      await respond(first, racing, 2, 'ACCEPTED');
      await Promise.all([
        respond(owner, racing, 2, 'ACCEPTED').catch(() => {}),
        api(owner, `/group-bookings/${racing}/cancel`, {}).catch(() => {}),
      ]);
      const final = await detail(owner, racing);
      assert.ok(['CONFIRMED', 'CANCELLED'].includes(final.status));
      assert.equal((await payments(racing)).length, final.status === 'CONFIRMED' ? 2 : 0);
    });
    await t.test('a paid participant needs a successful own payment, and Individual access stays owner-only', async () => {
      const { rows: [group] } = await db.query(`SELECT b.id FROM bookings b
        JOIN booking_participants p ON p.booking_id = b.id AND p.customer_id = $1
        WHERE b.status = 'CONFIRMED' AND b.booking_type = 'SHARED' AND p.status = 'PAID' LIMIT 1`, [first.id]);
      const outsider = await require('../src/services/authService').register({ name: 'Unrelated customer', email: 'unrelated@fitpod.test', password });
      await api(outsider, `/bookings/${group.id}`, undefined, 404);
      await db.query("UPDATE payments SET status = 'FAILED' WHERE booking_id = $1 AND customer_id = $2", [group.id, first.id]);
      try {
        const denied = await api(first, `/bookings/${group.id}`);
        assert.equal(denied.access_passcode, null);
        assert.equal(denied.passcode_valid_from, null);
        assert.notEqual((await api(owner, `/bookings/${group.id}`)).access_passcode, null);
      } finally {
        await db.query("UPDATE payments SET status = 'SUCCESS' WHERE booking_id = $1 AND customer_id = $2", [group.id, first.id]);
      }

      const { slots } = await api(owner, `/bookings/availability?date=${date.date}&podId=${pod.id}&durationId=${durationId}`);
      const { booking: { id } } = await api(owner, '/bookings', { bookingType: 'SOLO', podId: pod.id, durationId, startTime: slots[0].startTime }, 201);
      assert.equal((await api(owner, `/bookings/${id}`)).access_passcode, null);
      const { passcode } = await api(owner, `/bookings/${id}/pay-wallet`, {});
      const booking = await api(owner, `/bookings/${id}`);
      assert.ok(passcode && booking.access_passcode === passcode);
      assert.equal(booking.passcode_valid_until, booking.end_time);
      assert.equal(await passCount(id), 1);
      await api(first, `/bookings/${id}`, undefined, 404);
      await assertAccessPassRendered(mobileClient(owner), id, passcode);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await sandbox.close();
  }
});
