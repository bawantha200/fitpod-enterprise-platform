'use strict';
const assert = require('node:assert/strict');
const {adminPaymentRepository} = require('../../src/modules/payments/repositories/adminPaymentRepository');

async function prepare(query, reader, read) {
  await query(`
    CREATE TABLE payhere_payment_review(payment_id uuid REFERENCES payments, event text,
      received_at timestamptz DEFAULT now(), PRIMARY KEY(payment_id,event));
    CREATE TABLE cafe_card_refunds(payment_id uuid PRIMARY KEY REFERENCES payments,state text,checked_at timestamptz);
    CREATE TABLE booking_card_refunds(payment_id uuid PRIMARY KEY REFERENCES payments,
      amount numeric NOT NULL,state text NOT NULL,gateway_refund_reference text,
      review_required boolean NOT NULL,checked_at timestamptz);
    GRANT SELECT ON booking_card_refunds TO fitpod_shared_runtime;
    CREATE TABLE cafe_order_finance(order_id uuid PRIMARY KEY,payment_id uuid,payment_status text,refunded_at timestamptz);
    INSERT INTO payments(customer_id,amount,payment_type,payment_gateway,status,merchant_order_id,gateway_transaction_id,created_at)
      SELECT customer_id,50,'TOPUP','PAYHERE',CASE WHEN n=1 THEN 'FAILED' ELSE 'PENDING' END,
        'WTEST-'||n,CASE WHEN n=1 THEN 'GATEWAY-ONE' END,'2026-12-31 20:00+00'
      FROM wallets CROSS JOIN generate_series(1,24) n;
    INSERT INTO payhere_payment_review(payment_id,event) SELECT id,'LATE_SUCCESS' FROM payments WHERE merchant_order_id='WTEST-1';
    INSERT INTO bookings VALUES(gen_random_uuid());
    INSERT INTO cafe_orders VALUES(gen_random_uuid());
    INSERT INTO payments(customer_id,booking_id,payment_gateway,payment_type,amount,status,merchant_order_id)
      SELECT customer_id,b.id,'WALLET','BOOKING',80,'SUCCESS','B-REF' FROM wallets CROSS JOIN bookings b;
    INSERT INTO booking_payment_refunds(customer_id,booking_id,original_payment_id,amount)
      SELECT customer_id,booking_id,id,40 FROM payments WHERE merchant_order_id='B-REF';
    INSERT INTO payments(customer_id,booking_id,payment_gateway,payment_type,amount,status,merchant_order_id)
      SELECT customer_id,b.id,'PAYHERE','BOOKING',81.50,'SUCCESS','B-CARD-REF' FROM wallets CROSS JOIN bookings b;
    INSERT INTO booking_card_refunds SELECT id,amount,'REFUND_PENDING','12345',true,now()
      FROM payments WHERE merchant_order_id='B-CARD-REF';
    INSERT INTO payments(customer_id,cafe_order_id,payment_gateway,payment_type,amount,status,merchant_order_id)
      SELECT customer_id,c.id,'PAYHERE','CAFE_ORDER',60,'SUCCESS','C-REF' FROM wallets CROSS JOIN cafe_orders c;
    INSERT INTO cafe_order_finance SELECT cafe_order_id,id,'REFUNDED',now() FROM payments WHERE merchant_order_id='C-REF';
    INSERT INTO cafe_card_refunds SELECT id,'REFUND_PROCESSED',now() FROM payments WHERE merchant_order_id='C-REF';
  `);
  const repo=adminPaymentRepository(reader);
  const find=async search=>(await repo.list({search,limit:20})).items[0];
  assert.equal((await find('GATEWAY-ONE')).reviewAvailable,false);
  await query(read('../../database/proposals/admin_payment_evidence.sql'));
  for(const table of ['payhere_payment_review','cafe_card_refunds','cafe_order_finance']){
    await assert.rejects(reader.query('SELECT * FROM '+table),{code:'42501'});
  }
  const permissions=await reader.query(`SELECT has_table_privilege(current_user,'admin_payment_evidence','SELECT') AS allowed,
    has_table_privilege(current_user,'admin_payment_evidence','INSERT,UPDATE,DELETE') AS writes`);
  assert.deepEqual(permissions.rows,[{allowed:true,writes:false}]);
  const reviewed=await find('GATEWAY-ONE');
  assert.equal(reviewed.lateSuccess,true);
  assert.equal((await find(reviewed.id)).status,'FAILED');
  const entry=await repo.details((await find('WB-261229-ABCDEF')).id);
  assert.equal(entry.ledger.length,1);
  assert.equal((await repo.details((await find('B-REF')).id)).bookingRefund,'40.00');
  const cardRefund = (await repo.details((await find('B-CARD-REF')).id)).bookingCardRefund;
  assert.equal(Number(cardRefund.amount),81.5);
  assert.equal(cardRefund.destination,'ORIGINAL_PAYMENT_METHOD');
  assert.equal(cardRefund.status,'REFUND_PENDING');
  assert.equal(cardRefund.reference,'12345');
  assert.equal(cardRefund.reviewRequired,true);
  assert.ok(cardRefund.checkedAt);
  const permission = await reader.query("SELECT has_table_privilege(current_user,'booking_card_refunds','UPDATE') AS allowed");
  assert.equal(permission.rows[0].allowed,false);
  await assert.rejects(reader.query("UPDATE booking_card_refunds SET state='REFUND_PROCESSED'"),{code:'25006'});
  assert.equal((await find('C-REF')).cardRefund,'REFUND_PROCESSED');
  assert.equal(await find("' OR true --"),undefined);
  assert.equal(await find('%'),undefined);
  let cursor;
  const seen=new Set();
  do {
    const page=await repo.list({limit:7,search:'',cursor});
    for(const item of page.items){
      assert(!seen.has(item.id));
      seen.add(item.id);
    }
    cursor=page.nextCursor;
  } while(cursor);
  assert.equal(seen.size,28);
}

async function measure(run,resize){
  for(const screen of ['customer','list','details']){
  for(let i=0;i<600;i++){
    const stage=await run('window.paymentStage');
    if(stage===screen) break;
    if(stage==='done') return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  for(const width of [320,360,390,430,768,1024,1440]){
    await resize(width);
    await new Promise(resolve=>setTimeout(resolve,160));
    if(screen==='customer'){
      await run(`(async()=>{
        const button=()=>[...document.querySelectorAll('.portal-wallet button')].find(b=>b.textContent.includes('View payment details'));
        if(!document.querySelector('.portal-wallet [aria-label="Top-up payment details"]'))
          [...document.querySelectorAll('.portal-wallet article button')].find(b=>b.textContent.includes('Wallet top-up'))?.click();
        await new Promise(resolve=>setTimeout(resolve,80));
        button()?.click();
      })()`);
      for(let i=0;i<50&&!await run("document.body.innerText.includes('Wallet credit confirmed')");i++)
        await new Promise(resolve=>setTimeout(resolve,100));
      assert(await run("document.body.innerText.includes('Wallet credit confirmed')"));
    }
    const overflow=await run(`Math.max(0,...[document.scrollingElement,document.body,
      document.querySelector('[data-payment-workspace],.portal-wallet')].map(node=>node.scrollWidth-node.clientWidth))`);
    console.log('payment width',screen,width,overflow);
    assert.equal(overflow,0);
  }
  await run('window.paymentStage="checked"');
  }
}

module.exports={prepare,measure};
