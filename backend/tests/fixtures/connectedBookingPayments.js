'use strict';

const assert = require('node:assert/strict');
const https = require('node:https');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createBookingCardRefundWorker } = require('../../src/modules/booking/services/bookingCardRefundWorker');

module.exports = async function connectedBookingPayments({
  run, click, text, until, login, selectSlot, users, owner, openRole, getState, origin, cert,
  setStage, setCapture, responseLog, opening, createHash, randomUUID,
}) {
  const navigate = path => run('location.assign(' + JSON.stringify(path) + ')');
  const switchTo = async user => {
    await run("localStorage.removeItem('fitpod_token');localStorage.removeItem('fitpod_user')");
    await login(user);
  };
  const api = (path, body) => run(`(async () => {
    const response = await fetch(${JSON.stringify('/api'+path)}, {
      method: ${body ? "'POST'" : "'GET'"},
      headers: {Authorization:'Bearer '+localStorage.getItem('fitpod_token'), 'Content-Type':'application/json'},
      body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'}
    });
    return response.status;
  })()`);
  const cancel = async id => {
    await navigate('/customer/bookings/'+id);
    await click('button.bk-danger');
    await click('dialog button.bk-danger.solid');
    await text('Booking cancelled.');
    assert(responseLog.some(([method,path,status]) => method==='POST' &&
      path==='/api/bookings/'+id+'/cancel-paid' && status===200));
  };

  setStage('card reservation');
  // The enforcement suite's final published configuration allows only one day ahead.
  await selectSlot(1);
  await click('.nb-dialog button.nb-cta');
  await text('Continue to payment');
  const held = await getState();
  await click('.nb-dialog a[href$="/payment"]');
  setStage('card method selection');
  await click('.pay-methods button:nth-child(2):not(:disabled)');
  await text('Confirm and Pay');
  // Capture the form locally. CSP also blocks any external form destination.
  await run(`HTMLFormElement.prototype.submit = function () {
    const fields = new FormData(this);
    window.checkoutEvidence = {
      sandbox: this.action === 'https://sandbox.payhere.lk/pay/checkout',
      amount: fields.get('amount'), order: fields.get('order_id'), currency: fields.get('currency'),
    };
  }`);
  setStage('card checkout handoff');
  await click('.pay-action:not(:disabled)');
  await text('Confirm PayHere payment');
  await click('dialog button.pay-action');
  await until('Boolean(window.checkoutEvidence)');
  const handoff = await run('window.checkoutEvidence');
  assert(handoff.sandbox && handoff.currency === 'LKR' && handoff.amount === held.amount);
  assert.match(handoff.order, /^BW-\d{6}-[A-F0-9]{6}$/);
  const { rows: [payment] } = await owner.query(`SELECT id,merchant_order_id,amount::text,status
    FROM payments WHERE booking_id=$1 AND payment_gateway='PAYHERE'`, [held.id]);
  assert.equal(payment.merchant_order_id,handoff.order);
  assert.equal(payment.status,'PENDING');
  assert.equal(payment.amount,held.amount);
  const cardPath = '/customer/bookings/'+held.id;
  setStage('card pending reload');
  await run('location.reload()');
  await text('Payment status is unresolved');
  assert.equal((await getState()).passes,0);
  const gatewayId = randomUUID();
  const hash = input => createHash('md5').update(input).digest('hex').toUpperCase();
  const merchant = process.env.PAYHERE_MERCHANT_ID;
  const body = new URLSearchParams({ merchant_id:merchant, order_id:handoff.order,
    payhere_amount:held.amount, payhere_currency:'LKR', status_code:'2', payment_id:gatewayId,
    md5sig:hash(merchant+handoff.order+held.amount+'LKR2'+hash(process.env.PAYHERE_WEB_MERCHANT_SECRET)) });
  const notify = () => new Promise((resolve,reject) => {
    const request = https.request(origin+'/api/bookings/payhere/notify', {
      method:'POST', ca:readFileSync(join(cert,'ca.pem')), family:4,
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
    }, response => { response.resume(); resolve(response.statusCode); });
    request.on('error',reject);
    request.end(body.toString());
  });
  setStage('mock card settlement');
  assert.equal(await notify(),503);
  assert.equal((await getState()).passes,0);
  const capture = { order_id:handoff.order, payment_id:gatewayId, amount:held.amount, currency:'LKR',
    status:'RECEIVED', payment_method:{method:'VISA'}, merchant_id:merchant };
  setCapture(capture);
  assert.deepEqual(await Promise.all([notify(),notify()]),[200,200]);
  await run('location.reload()');
  await text('Booking confirmed');
  const paid = await getState();
  assert.deepEqual([paid.status,paid.payments,paid.passes,paid.debits,paid.balance],
    ['CONFIRMED',1,1,0,opening.balance]);
  assert.equal((await owner.query('SELECT gateway_transaction_id FROM payments WHERE id=$1',[payment.id])).rows[0].gateway_transaction_id,gatewayId);
  setStage('card receipt and history');
  await navigate(cardPath+'/receipt');
  await text('Amount paid');
  await text('PayHere');
  await navigate('/wallet/history');
  await text('Card booking');
  setStage('card cancellation');
  await cancel(held.id);
  await text('Original payment method');
  assert.equal(await run("document.body.innerText.includes('Your refund was credited to FitPod Wallet')"),false);
  await navigate(cardPath+'/receipt');
  await text('REFUND REQUESTED');
  const workerDb = { query: async (...args) => {
    const db = await openRole('fitpod_booking_refund_worker');
    try { return await db.query(...args); } finally { db.release(); }
  } };
  const { rows: jobs } = await workerDb.query("SELECT payment_id FROM booking_card_refund_jobs WHERE state='REFUND_REQUESTED'");
  assert.deepEqual(jobs,[{payment_id:payment.id}]);
  let submissions = 0;
  const gateway = {
    lookup: async () => capture,
    submit: async () => { submissions++; throw new Error('Simulated timeout'); },
  };
  const worker = () => createBookingCardRefundWorker({db:workerDb,gateway});
  setStage('card refund review');
  await Promise.all(jobs.flatMap(job => [worker().run(job.payment_id),worker().run(job.payment_id)]));
  assert.equal(submissions,1);
  const { rows: [pending] } = await workerDb.query('SELECT review_required, amount::text FROM booking_card_refunds WHERE payment_id=$1',[payment.id]);
  assert.deepEqual(pending,{review_required:true,amount:held.amount});
  await run('location.reload()');
  await text('REFUND PENDING');
  capture.status = 'REFUNDED';
  assert.equal(await worker().run(payment.id),'REFUND_PROCESSED');
  await run('location.reload()');
  await text('REFUND PROCESSED');
  assert.equal(await notify(),409);
  const closed = await getState();
  assert.deepEqual([closed.status,closed.pass_status,closed.balance,closed.debits,closed.refunds,submissions],
    ['CANCELLED','REVOKED',opening.balance,0,0,1]);
  assert.equal(responseLog.filter(([method,path])=>method==='POST' && path.endsWith('/payhere')).length,1);
  console.log('connected Booking card walkthrough passed');

  setStage('group booking creation');
  await selectSlot(1,true);
  await click('.gb-friends button:not(:disabled)');
  await click('.gb-setup button.gb-primary:not(:disabled)');
  await text('Confirm & Send Invitations');
  await click('.gb-setup button.gb-primary:not(:disabled)');
  await until("location.pathname.endsWith('/group')");
  const group = await getState();
  const groupPath = '/customer/bookings/'+group.id;
  const { rows: shares } = await owner.query(`SELECT bp.customer_id,cp.user_id,bp.status,bp.id AS invitation_id,
    bp.split_amount::text AS share,w.balance::text FROM booking_participants bp
    JOIN customer_profiles cp ON cp.id=bp.customer_id JOIN wallets w ON w.customer_id=cp.id
    WHERE bp.booking_id=$1 ORDER BY bp.customer_id`,[group.id]);
  assert.equal(shares.length,2);
  const cents = n => Math.round(Number(n)*100);
  assert.equal(shares.reduce((sum,row)=>sum+cents(row.share),0),cents(group.amount));
  assert.deepEqual([group.status,group.payments,group.passes],['PENDING',0,0]);
  const invitee = shares.find(row=>row.user_id===users[1].id);
  assert.equal(invitee.status,'PENDING');
  const respond = '/group-bookings/'+group.id+'/invitations/respond';
  const consent = {response:'ACCEPTED',round:1,amountCents:cents(invitee.share)};
  setStage('unauthorized participant');
  await switchTo(users[2]);
  assert.equal(await api(respond,consent),404);
  assert.equal(await api('/bookings/'+group.id+'/access/status'),403);
  await switchTo(users[1]);
  setStage('participant consent');
  await navigate('/customer/invitations/'+invitee.invitation_id);
  await text('Accept invitation');
  await text('0 of 2 paid');
  assert.equal(await api('/bookings/'+group.id+'/pay-wallet', {}),404);
  await click('.gb-card button.gb-primary:not(:disabled)');
  await text('Confirm acceptance');
  await click('.gb-consent button.gb-primary:not(:disabled)');
  await text('2 of 2 paid');
  assert([409,404].includes(await api(respond, consent)));
  assert.equal(await api('/bookings/'+group.id+'/access/status'),200);
  assert.equal(await run(`(async () => {
    const r = await fetch('/api/bookings/${group.id}/access/status', {
      headers:{Authorization:'Bearer '+localStorage.getItem('fitpod_token')}
    });
    const {data} = await r.json();
    return data.state === 'NOT_YET' && !data.credentialAvailable && !Object.hasOwn(data,'passcode');
  })()`),true);
  const checkShares = async refunded => {
    const { rows } = await owner.query(`SELECT p.customer_id,p.amount::text, w.balance::text,
      (SELECT count(*)::int FROM wallet_transactions t WHERE t.payment_id=p.id AND t.wallet_id=w.id
        AND t.amount=p.amount AND t.transaction_type='DEDUCTION') AS debits,
      (SELECT count(*)::int FROM booking_payment_refunds r JOIN wallet_transactions t ON t.id=r.wallet_transaction_id
        WHERE r.original_payment_id=p.id AND r.customer_id=p.customer_id AND t.wallet_id=w.id
        AND t.amount=p.amount AND t.transaction_type='CREDIT') AS credits
      FROM payments p JOIN wallets w ON w.customer_id=p.customer_id
      WHERE p.booking_id=$1 AND p.status='SUCCESS' AND p.payment_gateway='WALLET'`,[group.id]);
    assert.equal(rows.length,shares.length);
    for (const share of shares) {
      const row = rows.find(r=>r.customer_id===share.customer_id);
      assert.equal(row.amount,share.share);
      assert.equal(cents(row.balance),cents(share.balance)-(refunded?0:cents(share.share)));
      assert.deepEqual([row.debits,row.credits],[1,refunded?1:0]);
    }
  };
  await checkShares(false);
  assert.equal((await getState()).passes,1);
  await navigate(groupPath+'/receipt');
  await text('Your share paid');
  await text(Number(invitee.share).toLocaleString('en-LK',{minimumFractionDigits:2}));
  await navigate('/wallet/history');
  await text('Wallet booking');
  setStage('group cancellation');
  await switchTo(users[0]);
  await cancel(group.id);
  await text('Refund completed');
  await checkShares(true);
  assert.equal((await getState()).pass_status,'REVOKED');
  await switchTo(users[1]);
  await navigate(groupPath+'/receipt');
  await text('Credited to FitPod Wallet');
  await checkShares(true);
  console.log('connected Booking group walkthrough passed');
};
