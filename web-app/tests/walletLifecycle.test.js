import test from 'node:test';
import assert from 'node:assert/strict';
import { walletApi } from '../src/admin/features/wallet-management/walletApi.js';
import { eligibility, unchanged } from '../src/customer/features/payment/models/checkout.js';

test('inactive Wallet invalidates a reviewed debit without invalidating the booking hold',()=>{
  const hold={state:'hold',deadline:50,balance:1000,amount:1000};
  const inactive={...hold,inactive:true};
  assert.equal(eligibility(hold,10),'ready');
  assert.equal(eligibility(inactive,10),'inactive');
  assert.equal(unchanged(hold,inactive,10),false);
  assert.equal(eligibility(inactive,50),'expired');
  assert.equal(inactive.state,'hold');
});

test('Admin filter and confirmed transition use the existing session transport',async()=>{
  const calls=[];
  const api=walletApi(async options=>{
    calls.push(options);
    return {data:{success:true,data:{changed:false}}};
  });
  await api.list({search:'test',status:'INACTIVE'});
  assert.deepEqual(calls[0].params,{search:'test',status:'INACTIVE'});
  const data={status:'ACTIVE',reason:'REVIEW',expectedCount:1,correlation:crypto.randomUUID()};
  assert.equal(await api.transition('demo',data),false);
  assert.deepEqual(calls[1],{path:'/wallets/demo/status',method:'PATCH',data});
  await assert.rejects(walletApi(async()=>({data:{success:true,data:{}}})).transition('demo',data));
});
