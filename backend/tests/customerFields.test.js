const test = require('node:test');
const assert = require('node:assert/strict');
const fields = require('../src/modules/booking/validators/customerFields');
const id = '10000000-0000-4000-8000-000000000001';
const slot = { podId:id, durationId:id, startTime:'2090-03-01T10:00:00+05:30' };
const solo = { ...slot, bookingType:'SOLO' };
const group = { ...slot, inviteeCustomerProfileIds:[id] };

async function check(name, body, status, query = {}) {
  const req = { body, query };
  for (const rule of fields[name].slice(0,-1)) await rule.run(req);
  const res = { status(code) { assert.equal(code,status); return this; },
    json(value) { assert.equal(value.success,false); assert.equal(value.message,'Validation failed'); } };
  fields[name].at(-1)(req,res,()=>assert.equal(status,200));
}

test('Mobile and Web creation, dated selection and legacy requests', async () => {
  for (const [name,value] of [['solo',solo],['group',group]]) {
    await check(name,value,200);
    await check(name,{ ...value,selectionKey:'stamp' },200);
  }
  await check('group',{ ...group,selectionKey:'stamp',amountCents:75000,requestKey:id },200);
  await check('eligibility',{ ...slot,participantCount:2,selectedFriendIds:[id] },200);
  await check('eligibility',{ ...slot,participantCount:2,selectedCount:1 },200);
  await check('response',{ response:'DECLINED' },200);
  await check('response',{ response:'ACCEPTED',round:2,amountCents:75000 },200);
  await check('empty',undefined,200);
  await check('empty',{},200);
  await check('durations',undefined,200,{ includeOptions:'1',date:'2090-03-01' });
  await check('paymentStatus',undefined,200,{ orderId:'order' });
});

test('reject unexpected identity, price, status and configuration evidence', async () => {
  for (const key of ['userId','customerId','price','totalAmount','status','payment_status',
    'configuration_revision','occupied_until','hold_expires_at','other']) {
    for (const [name,value] of [['solo',solo],['group',group],['empty',{}],['response',{response:'ACCEPTED'}]])
      await check(name,{...value,[key]:id},400);
  }
  await check('availability',undefined,400,{ price:'100' });
  await check('solo',solo,400,{ userId:id });
});

test('reject nested fields, array coercion and non-object bodies', async () => {
  await check('solo',{ ...solo,podId:[id] },400);
  await check('solo',{ ...solo,selectionKey:{version:3} },400);
  await check('group',{ ...group,inviteeCustomerProfileIds:[{id,price:1}] },400);
  await check('eligibility',{ ...slot,selectedFriendIds:[[id]] },400);
  await check('response',{ response:'ACCEPTED',amountCents:{amount:1} },400);
  await check('empty',[],400);
});
