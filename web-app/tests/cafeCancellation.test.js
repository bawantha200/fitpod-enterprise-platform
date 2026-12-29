import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import mobile from '../../customer-mobile/src/services/cafeOrderApi.cjs';
import * as web from '../src/shared/services/cafe/cafeOrderApi.js';
import * as webModel from '../src/customer/features/cafe-storefront/models/cancellation.js';

const source = await readFile(new URL('../../customer-mobile/src/models/cancellation.js', import.meta.url));
const mobileModel = await import('data:text/javascript;base64,' + source.toString('base64'));

for (const [name, api, model] of [['mobile',mobile,mobileModel],['web',web,webModel]]) {
  const order = {id:'abc',orderNumber:'1',source:'mobile',items:[],status:'pending',total:250,
    paymentStatus:'PAID',paymentReference:'CF-'+'a'.repeat(32),paymentMethod:'wallet',paidAt:'2026-01-01'};
  const info = patch => model.cancellationInfo(api.mapCafeOrder({...order,...patch}));
  test(name + ' cancellation eligibility, destination and refund evidence', () => {
    for (const status of ['accepted','preparing','ready','completed','cancelled','rejected']) {
      assert.equal(info({status}).summary,undefined);
    }
    assert.equal(info({legacy:true}).summary,undefined);
    assert.equal(info({paymentStatus:'PENDING'}).summary,undefined);
    assert.match(info({paymentStatus:'PENDING',paymentReference:null}).refund,/No refund/);
    assert.match(info({}).refund,/Wallet/);
    const card = {paymentMethod:'online',paymentReference:'CW-'+'b'.repeat(32)};
    assert.equal(info(card).summary,undefined);
    assert.match(info({...card,cardCancellationAvailable:true}).refund,/original payment method/);
    for (const state of ['REQUESTED','PENDING','PROCESSING','PROCESSED','FAILED']) {
      const {message} = info({...card,status:'cancelled',cardRefundStatus:'REFUND_'+state});
      assert.match(message,/original payment method/);
      assert.equal(message.includes('processed'),state==='PROCESSED');
      assert.doesNotMatch(message,/Wallet/);
    }
  });

  test(name + ' mocked cancellation request allowlists the preview and reads the server result', async () => {
    let calls=0;
    const service = api.createCafeOrderApi(async request => {
      calls++;
      assert.equal(request.path,'/orders/abc/cancel');
      assert.equal(request.method,'POST');
      assert.deepEqual(Object.keys(request.data).sort(),['paymentMethod','paymentReference','paymentStatus','reason','total']);
      return {data:{success:true,data:{...order,status:'cancelled',paymentStatus:'REFUNDED',refundedAt:'2026-01-02'}}};
    });
    const result = await service.cancelCustomerOrder({...order,unrelated:true},model.cancellationReasons[0]);
    assert.equal(calls,1);
    assert.match(model.cancellationInfo(result).message,/refunded to your FitPod Wallet/);
  });
}
