// Isolated JavaScript bridge only. No native SDK, network or financial operation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { createCafeOrderApi } = require('../src/services/cafeOrderApi.cjs');

test('Café contact retry and mocked native PayHere handoff', async () => {
  let attempts = 0;
  const api = createCafeOrderApi(async ({data}) => {
    assert.equal(data.channel,'mobile');
    if (!attempts++) {
      assert.equal(data.contactPhone,undefined);
      throw Object.assign(new Error(),{response:{status:409,data:{data:{code:'PHONE_REQUIRED'}}}});
    }
    assert.equal(data.contactPhone,'0770000000');
    return {data:{success:true,data:{checkout:{phone:data.contactPhone,currency:'LKR',amount:'1250.00',
      sandbox:true,orderId:'CM-'+'a'.repeat(32),notifyUrl:'https://example.invalid/api/cafe/payhere/notify'}}}};
  });
  await assert.rejects(api.payment('fixture',null,'pay'),{code:'PHONE_REQUIRED'});
  const {checkout} = await api.payment('fixture',null,'pay','0770000000');
  const source = fs.readFileSync(require.resolve('../src/features/payments/payHereSdk.js'),'utf8');
  const open = vm.runInNewContext(source.replace(/^export (?=const |function )/gm,'')+'\nopenPayHere',{
    process: {env:{}},
    require: name => {
      if (name === './payHereDiagnosticStages.cjs') return require('../src/features/payments/payHereDiagnosticStages.cjs');
      if (name === 'react-native') return {NativeModules:{PayhereOfficial:{startPayment(){}}}};
      assert.equal(name,'@payhere/payhere-mobilesdk-reactnative');
      return {default:{ startPayment(payload, completed) {
        assert.equal(payload.order_id,checkout.orderId);
        assert.equal(payload.amount,'1250.00');
        assert.equal(payload.currency,'LKR');
        assert.equal(payload.sandbox,true);
        assert.equal(payload.notify_url,checkout.notifyUrl);
        assert.equal(payload.phone,checkout.phone);
        completed('synthetic');
      }}};
    },
  });
  assert.equal((await open(checkout)).type,'completed');
});
