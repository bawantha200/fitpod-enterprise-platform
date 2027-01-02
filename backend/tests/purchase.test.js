const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {savePurchase} = require('../src/modules/inventory/repositories/savePurchase');
const staff = {name:'Tester',permissions:['purchases.record','purchases.read','materials.read','stock.read'].map(p=>'inventory.'+p)};
const line = {materialId:randomUUID(),qty:'2',unitCost:'20.25'};
const receipt = {requestId:randomUUID(),supplier:'Farm',invoice:'INV-1',date:new Date().toISOString().slice(0,10),lines:[line]};
test('rejects unauthorized, duplicate material and invalid purchase requests before connecting', async () => {
  assert.equal((await savePurchase(null,'purchases',receipt,{permissions:[]})).status,403);
  for (const patch of [{lines:[line,line]}, {supplier:' '}, {date:'2099-01-01'}, {lines:[{...line,qty:-1}]}]) {
    assert.equal((await savePurchase(null,'purchases',{...receipt,...patch},staff)).status,400);
  }
});
