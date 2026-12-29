const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const service = require('../src/modules/booking/services/bookingPayhereService');
const gateway = require('../src/modules/payments/services/payhereService');

test('web checkout uses only the web signing configuration and authoritative booking amount', async t => {
  const old = process.env.PUBLIC_BASE_URL;
  process.env.PUBLIC_BASE_URL = 'https://example.invalid';
  t.after(() => { if (old === undefined) delete process.env.PUBLIC_BASE_URL; else process.env.PUBLIC_BASE_URL = old; });
  const webMerchantSecret = randomUUID();
  const config = { merchantId:randomUUID(), merchantSecret:randomUUID(), webMerchantSecret, sandbox:true };
  const payhereService = { ...gateway, getConfig:() => config };
  const request = { bookingId:randomUUID(), userId:randomUUID(), channel:'web', phone:'0000000000', amount:1 };
  let calls = 0;
  const repository = { createCheckoutOrder: async args => {
    calls++;
    assert.equal(args.web,true);
    assert.match(args.orderId,/^BW-/);
    return { ...args, amount:100.01 };
  } };
  const result = await service.createCheckout(request, { repository, payhereService });
  assert.equal(result.amount,'100.01');
  assert.ok(result.hash === gateway.generateCheckoutHash({ ...result, merchantSecret:webMerchantSecret }));
  assert.ok(!JSON.stringify(result).includes(webMerchantSecret));
  delete config.webMerchantSecret;
  await assert.rejects(service.createCheckout(request,{repository,payhereService}),{statusCode:503});
  assert.equal(calls,1);
});
