import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {CAFE_ORDER_PATHS} from '../src/customer/features/cafe-storefront/constants/cafeCustomerConfig.js';

test('Café checkout submits from the storefront to the pre-opened popup', () => {
  const source = readFileSync(new URL('../src/customer/features/cafe-storefront/services/cafePayhere.js', import.meta.url),'utf8')
    .replace(/^import .*;$/m,'').replace('export function','function');
  const origin = 'https://localhost:5174';
  const popup = {closed:false, opener:{}};
  const fields = {};
  let attached = false, submitted = 0;
  const form = {
    appendChild(input) { fields[input.name] = input.value; },
    submit() {
      assert.ok(attached);
      assert.equal(this.method,'POST');
      assert.equal(this.action,'https://sandbox.payhere.lk/pay/checkout');
      assert.ok(this.target);
      assert.equal(this.target,popup.name);
      assert.equal(popup.opener,null);
      submitted++;
    },
    remove() { attached = false; },
  };
  const document = {
    createElement: tag => tag === 'form' ? form : {},
    body: {appendChild(node) { attached = node === form; }},
  };
  const open = vm.runInNewContext(source + '\nopenCheckout', {
    document, CAFE_ORDER_PATHS, window:{location:{origin},crypto:{randomUUID:()=> 'synthetic'}},
  });
  const payment = {orderId:'CW-'+'a'.repeat(32),amount:'1150.00',currency:'LKR',sandbox:true,
    notifyUrl:'https://callback.invalid/api/cafe/payhere/notify',hash:'synthetic'};
  open(payment,'test',popup);
  assert.equal(submitted,1);
  assert.equal(attached,false);
  assert.equal(fields.return_url,origin+'/cafe-order/orders/test');
  assert.equal(fields.cancel_url,fields.return_url);
  assert.equal(fields.notify_url,payment.notifyUrl);
  assert.equal(fields.amount,payment.amount);
  assert.equal(fields.order_id,payment.orderId);
  assert.equal(fields.hash,payment.hash);
});
