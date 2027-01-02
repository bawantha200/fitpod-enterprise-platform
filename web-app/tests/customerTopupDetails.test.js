import test from 'node:test';
import assert from 'node:assert/strict';
import { topupFields } from '../src/customer/features/wallet/models/topupFields.js';
import { verifiedTopup } from '../src/customer/features/wallet/models/activity.js';

const id='WB-261229-ABCDEF';
const record={orderId:id,amount:100,currency:'LKR',method:'PAYHERE',status:'paid',transactionId:'entry',
  creditConfirmed:true,verification:'credited',paymentReference:'gateway',raw:'excluded'};
test('receipt requires matching credit, order and transaction',()=>{
  assert.match(JSON.stringify(topupFields(record,id)),/Wallet credit confirmed/);
  assert.doesNotMatch(JSON.stringify(topupFields(record,id)),/excluded/);
  assert.equal(topupFields(record,'other'),null);
  for(const change of [{verification:'review'},{transactionId:null},{creditConfirmed:false}]){
    assert.equal(verifiedTopup({...record,...change},id),null);
    assert.doesNotMatch(JSON.stringify(topupFields({...record,...change},id)),/Wallet credit confirmed/);
  }
});
test('unresolved, failed and cancelled detail states never substitute zero or a credit',()=>{
  for(const verification of ['pending','failed','cancelled','awaiting_credit','review','refunded','reversed']){
    const fields=topupFields({...record,verification,amount:null},id);
    assert.equal(fields[1][1],'Unavailable');
    assert.doesNotMatch(fields[0][1],/credit confirmed/);
  }
});
