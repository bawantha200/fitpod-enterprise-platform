const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createTwoRoundSandbox, createSandboxApp } = require('./twoRoundSandbox');
const { dispatchTwoRound } = require('../src/modules/booking/repositories/twoRoundGroupRepository');
const { createCheckoutOrder, processNotification } = require('../src/modules/booking/repositories/bookingPayhereRepository');
const { cancelPaidBooking } = require('../src/modules/booking/services/paidBookingCancellationService');

test('paid cancellation through the authenticated Booking API on isolated PostgreSQL', async (t) => {
  const sandbox = await createTwoRoundSandbox(randomUUID());
  const { executor: db, accounts: [owner, participant], pod, schema } = sandbox;
  const app = createSandboxApp(db, { paidCancellationDev: true });
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const request = async (account, path, { body, status = 200 } = {}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...(account && { Authorization: `Bearer ${account.token}` }), 'Content-Type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const json = await response.json();
      assert.equal(response.status, status, json.message);
      return json.data;
    };
    const { rows: [calendar] } = await db.query(
      "SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Colombo')::date + 1, 'YYYY-MM-DD') AS date"
    );
    const durations = await request(owner, '/bookings/durations');
    const durationId = durations.find((item) => Number(item.durationMinutes ?? item.duration_minutes) === 60).id;
    const availability = () => request(owner, `/bookings/availability?date=${calendar.date}&podId=${pod.id}&durationId=${durationId}`);
    const createAt = (startTime, status = 201) => request(owner, '/bookings', {
      body: { podId: pod.id, durationId, startTime, bookingType: 'SOLO' }, status,
    });
    const createSolo = async ({ walletPay = true } = {}) => {
      const { slots } = await availability();
      assert.ok(slots.length);
      const { booking } = await createAt(slots[0].startTime);
      if (walletPay) await request(owner, `/bookings/${booking.id}/pay-wallet`, { body: {} });
      return booking;
    };
    const details = (id, account = owner) => request(account, `/bookings/${id}`);
    const cancel = (id, account = owner, status = 200) => request(account, `/bookings/${id}/cancel-paid`, { body: {}, status });
    const accounting = async (id) => ({
      payments: (await db.query('SELECT * FROM payments WHERE booking_id = $1 ORDER BY id', [id])).rows,
      ledger: (await db.query('SELECT * FROM wallet_transactions WHERE reference_id = $1 ORDER BY id', [id])).rows,
      wallets: (await db.query('SELECT * FROM wallets ORDER BY id')).rows,
    });
    const assertRefundAccounting = async (id, before, fundedPayments) => {
      const after = await accounting(id);
      assert.deepEqual(after.payments, before.payments);
      const credits = after.ledger.filter((entry) => entry.transaction_type === 'CREDIT'
        && entry.description === 'Booking cancellation refund');
      assert.equal(credits.length, fundedPayments.length);
      for (const payment of fundedPayments) {
        const wallet = before.wallets.find((entry) => entry.customer_id === payment.customer_id);
        const credit = credits.find((entry) => entry.wallet_id === wallet?.id);
        assert.ok(wallet, `Wallet not found for payment ${payment.id}`);
        assert.ok(credit, `Refund credit not found for payment ${payment.id}`);
        assert.equal(Number(credit.amount), Number(payment.amount));
        assert.equal(credit.reference_id, id);
        const creditedWallet = after.wallets.find((entry) => entry.id === wallet.id);
        assert.equal(Math.round((Number(creditedWallet.balance) - Number(wallet.balance)) * 100),
          Math.round(Number(payment.amount) * 100));
        const account = [owner, participant].find((entry) => entry.id === payment.customer_id);
        const receipt = await details(id, account);
        assert.equal(Number(receipt.paid_refund.amount), Number(payment.amount));
        assert.equal(receipt.paid_refund.destination, 'FITPOD_WALLET');
      }
      return after;
    };
    const state = async (id) => (await db.query(`SELECT b.status, b.payment_status, b.cancelled_at,
      b.cancellation_reason, bp.status AS pass FROM bookings b LEFT JOIN booking_passcodes bp ON bp.booking_id = b.id
      WHERE b.id = $1`, [id])).rows[0];
    const callback = (orderId, amount, statusCode) =>
      processNotification({ orderId, amount, currency: 'LKR', statusCode, paymentId: randomUUID() });
    async function checkout(id) {
      const order = await createCheckoutOrder({ bookingId: id, userId: owner.userId, orderId: randomUUID() });
      return order;
    }

    await t.test('Individual owner can cancel once and the freed slot is available', async () => {
      const booking = await createSolo();
      const { id } = booking;
      const before = await accounting(id);
      assert.equal(before.ledger.filter((entry) => entry.transaction_type === 'DEDUCTION').length, 1);
      const eligible = await details(id);
      assert.equal(eligible.paid_cancellation.expected_refund.amount, before.payments[0].amount);
      const { rows: [confirmation] } = await db.query(
        'SELECT created_at FROM booking_passcodes WHERE booking_id = $1', [id]
      );
      assert.equal(eligible.paid_cancellation.deadline, new Date(confirmation.created_at.getTime() + 3600000).toISOString());
      assert.ok(Date.parse(eligible.paid_cancellation.server_now) < Date.parse(eligible.paid_cancellation.deadline));
      assert.equal(eligible.paid_cancellation.refund_processing, 'WALLET_CREDIT_ON_CONFIRM');
      assert.match(eligible.access_passcode, /^\d{6}$/);
      await cancel(id, null, 401);
      await cancel(id, participant, 404);
      await request(owner, `/bookings/${id}/cancel`, { body: {}, status: 409 });
      assert.equal((await availability()).slots.some((slot) => Date.parse(slot.startTime) === Date.parse(booking.start_time)), false);
      assert.deepEqual(await accounting(id), before);

      const result = await cancel(id);
      assert.equal(result.already_cancelled, false);
      assert.equal(result.refund_processing, 'CREDITED');
      assert.equal(result.refund.destination, 'FITPOD_WALLET');
      assert.deepEqual(await cancel(id), { ...result, already_cancelled: true });
      const after = await assertRefundAccounting(id, before, before.payments);
      assert.equal((await state(id)).pass, 'REVOKED');
      assert.equal((await state(id)).cancelled_at.toISOString(), result.cancelled_at);
      assert.match((await state(id)).cancellation_reason, /Paid booking cancelled by customer/);
      const cancelled = await details(id);
      assert.equal(cancelled.status, 'CANCELLED');
      assert.equal(cancelled.payment_status, 'COMPLETED');
      assert.equal(cancelled.access_passcode, null);
      assert.equal(cancelled.access_passcode_status, 'REVOKED');
      assert.equal(cancelled.paid_cancellation, null);
      assert.equal(cancelled.paid_refund.id, result.refund.id);
      assert.deepEqual(await accounting(id), after);
      assert.ok((await availability()).slots.some((slot) => Date.parse(slot.startTime) === Date.parse(booking.start_time)));
    });

    await t.test('Group organizer cancels the entire settled Group while paid members keep their history', async () => {
      const { slots: [slot] } = await availability();
      const bookingRequest = { podId: pod.id, durationId, startTime: slot.startTime };
      const quote = await request(owner, '/group-bookings/friends/eligibility', {
        body: { ...bookingRequest, participantCount: 2, selectedFriendIds: [participant.id] },
      });
      const { booking: { id } } = await request(owner, '/group-bookings', {
        body: { ...bookingRequest, inviteeCustomerProfileIds: [participant.id],
          requestKey: quote.requestKey, amountCents: quote.organizerShareCents }, status: 201,
      });
      const group = await request(participant, `/group-bookings/${id}`);
      await request(participant, `/group-bookings/${id}/invitations/respond`, {
        body: { round: 1, response: 'ACCEPTED', amountCents: Math.round(Number(group.viewer.splitAmount) * 100) },
      });
      await dispatchTwoRound(db);
      const before = await accounting(id);
      assert.equal(before.payments.length, 2);
      // History values are not payment evidence. The preview must use the debited amount.
      await db.query('UPDATE booking_participants SET split_amount = 1.23 WHERE booking_id = $1', [id]);
      const members = (await db.query('SELECT * FROM booking_participants WHERE booking_id = $1 ORDER BY id', [id])).rows;
      assert.equal((await details(id)).paid_cancellation.expected_refund.amount,
        before.payments.find((p) => p.customer_id === owner.id).amount);
      assert.equal((await details(id, participant)).paid_cancellation, null);
      await cancel(id, participant, 404);
      await cancel(id);
      await assertRefundAccounting(id, before, before.payments);
      assert.deepEqual((await db.query('SELECT * FROM booking_participants WHERE booking_id = $1 ORDER BY id', [id])).rows, members);
      for (const account of [owner, participant]) {
        const { bookings } = await request(account, '/bookings/my');
        assert.equal(bookings.find((entry) => entry.id === id).status, 'CANCELLED');
        const item = await details(id, account);
        assert.equal(item.access_passcode, null);
        assert.equal(item.payment_status, 'COMPLETED');
        assert.equal(item.viewer_payment_status, 'SUCCESS');
      }
    });

    await t.test('keeps the full confirmation hour when the session starts sooner', async () => {
      const { id } = await createSolo();
      const { rows: [confirmation] } = await db.query(
        'SELECT created_at FROM booking_passcodes WHERE booking_id = $1', [id]
      );
      await db.query(`UPDATE bookings SET start_time = clock_timestamp() + interval '5 minutes',
        created_at = clock_timestamp() - interval '61 minutes' WHERE id = $1`, [id]);
      const eligible = await details(id);
      assert.equal(eligible.paid_cancellation.deadline,
        new Date(confirmation.created_at.getTime() + 3600000).toISOString());
      assert.ok(Date.parse(eligible.paid_cancellation.deadline) > Date.parse(eligible.start_time));
      await db.query("UPDATE booking_passcodes SET created_at = clock_timestamp() - interval '61 minutes' WHERE booking_id = $1", [id]);
      await cancel(id, owner, 409);
      assert.equal((await details(id)).paid_cancellation, null);
      assert.equal((await state(id)).pass, 'ACTIVE');
    });

    await t.test('equality with the deadline is rejected using the database clock', async () => {
      const { id } = await createSolo();
      await db.query(`CREATE FUNCTION ${schema}.clock_timestamp() RETURNS timestamptz
        LANGUAGE sql AS 'SELECT current_setting(''fitpod_test.clock'')::timestamptz'`);
      const { rows: [row] } = await db.query(
        "UPDATE bookings SET start_time = clock_timestamp() + interval '5 minutes' WHERE id = $1 RETURNING start_time::text AS deadline", [id]
      );
      await db.query("UPDATE booking_passcodes SET created_at = $2::timestamptz - interval '60 minutes' WHERE booking_id = $1",
        [id, row.deadline]);
      const runtime = {
        mode: 'ISOLATED_DEVELOPMENT',
        executor: {
          async connect() {
            const client = await db.connect();
            try {
              await client.query(`SET search_path TO ${schema}, pg_catalog, pg_temp`);
              await client.query("SELECT set_config('fitpod_test.clock', $1, false)", [row.deadline]);
              return client;
            } catch (error) {
              client.release(error);
              throw error;
            }
          },
        },
      };
      try {
        await assert.rejects(cancelPaidBooking(id, owner.userId, runtime), /deadline has passed/);
        assert.equal((await state(id)).status, 'CONFIRMED');
      } finally {
        await db.query(`DROP FUNCTION ${schema}.clock_timestamp()`);
      }
    });

    await t.test('rejects unpaid, expired, completed and other cancelled bookings', async () => {
      const { id } = await createSolo({ walletPay: false });
      await cancel(id, owner, 409);
      await db.query("UPDATE bookings SET status = 'EXPIRED' WHERE id = $1", [id]);
      await cancel(id, owner, 409);
      await db.query("UPDATE bookings SET status = 'COMPLETED', payment_status = 'COMPLETED' WHERE id = $1", [id]);
      await cancel(id, owner, 409);
      await db.query("UPDATE bookings SET status = 'CANCELLED', cancelled_at = clock_timestamp() WHERE id = $1", [id]);
      await cancel(id, owner, 409);
      assert.equal((await state(id)).status, 'CANCELLED');
    });

    await t.test('PayHere confirmation is distinguished from late success, and duplicate attribution blocks cancellation', async () => {
      const { id } = await createSolo({ walletPay: false });
      const late = await checkout(id);
      assert.equal((await callback(late.orderId, late.amount, -1)).outcome, 'failed');
      const original = await checkout(id);
      assert.equal((await callback(original.orderId, original.amount, 2)).outcome, 'paid');
      const { rows: [soonSession] } = await db.query(
        "UPDATE bookings SET start_time = clock_timestamp() + interval '5 minutes' WHERE id = $1 RETURNING start_time", [id]
      );
      const { rows: [cardConfirmation] } = await db.query(
        'SELECT created_at FROM booking_passcodes WHERE booking_id = $1', [id]
      );
      const paidByCard = await accounting(id);
      assert.equal(paidByCard.ledger.filter((entry) => entry.transaction_type === 'DEDUCTION').length, 0);
      assert.equal((await callback(late.orderId, late.amount, 2)).outcome, 'late_payment_reconciliation_required');
      const cardPreview = (await details(id)).paid_cancellation;
      assert.equal(cardPreview.expected_refund.amount, Number(original.amount).toFixed(2));
      assert.equal(cardPreview.deadline, new Date(cardConfirmation.created_at.getTime() + 3600000).toISOString());
      assert.ok(Date.parse(cardPreview.deadline) > Date.parse(soonSession.start_time));
      const result = await db.query(`UPDATE payments p SET paid_at = b.updated_at FROM bookings b
        WHERE b.id = p.booking_id AND p.merchant_order_id = $1 RETURNING p.id`, [late.orderId]);
      assert.equal(result.rowCount, 1);
      assert.equal((await details(id)).paid_cancellation, null);
      await cancel(id, owner, 409);
      await db.query("UPDATE payments SET paid_at = clock_timestamp() WHERE merchant_order_id = $1", [late.orderId]);
      const before = await accounting(id);
      await cancel(id);
      const originalPayment = before.payments.find((p) => p.merchant_order_id === original.orderId);
      const after = await assertRefundAccounting(id, before, [originalPayment]);
      assert.equal(after.ledger.filter((entry) => entry.transaction_type === 'CREDIT').length, 1);
      assert.equal((await details(id)).payment_date, before.payments.find((p) => p.merchant_order_id === original.orderId).paid_at.toISOString());
    });

    await t.test('a late PayHere receipt does not displace the original Wallet payment', async () => {
      const { id } = await createSolo({ walletPay: false });
      const late = await checkout(id);
      assert.equal((await callback(late.orderId, late.amount, -1)).outcome, 'failed');
      await request(owner, `/bookings/${id}/pay-wallet`, { body: {} });
      assert.equal((await callback(late.orderId, late.amount, 2)).outcome, 'late_payment_reconciliation_required');
      const before = await accounting(id);
      const original = before.payments.find((payment) => payment.payment_gateway === 'WALLET');
      assert.equal((await details(id)).paid_cancellation.expected_refund.amount, original.amount);
      await cancel(id);
      const cancelled = await details(id);
      assert.equal(cancelled.payment_method, 'WALLET');
      assert.equal(cancelled.payment_date, original.paid_at.toISOString());
      const after = await assertRefundAccounting(id, before, [original]);
      assert.equal(after.ledger.filter((entry) => entry.transaction_type === 'CREDIT').length, 1);
    });

    await t.test('a revocation failure rolls back the cancellation and leaves the Access Pass active', async () => {
      const { id } = await createSolo();
      const before = await state(id);
      await db.query("ALTER TABLE booking_passcodes ADD CONSTRAINT fixture_deny_revoke CHECK (status <> 'REVOKED') NOT VALID");
      try {
        await cancel(id, owner, 500);
        assert.deepEqual(await state(id), before);
        assert.match((await details(id)).access_passcode, /^\d{6}$/);
      } finally {
        await db.query('ALTER TABLE booking_passcodes DROP CONSTRAINT fixture_deny_revoke');
      }
      await cancel(id);
    });

    await t.test('a reservation and two cancellations serialize on the same pod', async () => {
      const booking = await createSolo();
      const { id } = booking;
      const client = await db.connect();
      await client.query('BEGIN');
      await client.query('SELECT id FROM pods WHERE id = $1 FOR UPDATE', [pod.id]);
      const requests = [cancel(id), cancel(id), createAt(booking.start_time, 201)];
      const results = Promise.allSettled(requests);
      // Reservation can legitimately win the first lock race and see the still-paid booking.
      // Accept a 409 in that case, then verify that only one hold can claim the released slot.
      try {
        assert.equal((await state(id)).status, 'CONFIRMED');
      } finally {
        await client.query('COMMIT');
        client.release();
      }
      const [first, second, reservation] = await results;
      assert.equal(first.status, 'fulfilled', first.reason?.message);
      assert.equal(second.status, 'fulfilled', second.reason?.message);
      assert.deepEqual([first.value.already_cancelled, second.value.already_cancelled].sort(), [false, true]);
      assert.equal(first.value.cancelled_at, second.value.cancelled_at);
      if (reservation.status === 'rejected') {
        assert.equal(reservation.reason.actual, 409);
        await createAt(booking.start_time);
      }
      await createAt(booking.start_time, 409);
      assert.equal((await state(id)).pass, 'REVOKED');
    });

    await t.test('ordinary app mode hides the preview and fails closed with no writes', async () => {
      const { id } = await createSolo();
      const before = await state(id);
      delete app.locals.paidBookingCancellation;
      assert.equal((await details(id)).paid_cancellation, null);
      await cancel(id, owner, 503);
      assert.deepEqual(await state(id), before);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await sandbox.close();
  }
});
