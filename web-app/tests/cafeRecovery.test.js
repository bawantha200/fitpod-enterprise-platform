import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

for (const native of [true,false]) {
  test((native ? 'Mobile' : 'Web') + ' cart restart, expiration, logout and isolation', async () => {
    const base = native ? '../../customer-mobile/src/' : '../src/customer/features/cafe-storefront/';
    const source = file => readFileSync(new URL(base + file,import.meta.url),'utf8');
    const data = new Map();
    const storage = {getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
    let logout;
    async function start(id) {
      storage.setItem('fitpod_user',JSON.stringify({id}));
      const context = {storage,localStorage:storage,window:{addEventListener(name,fn){
        if (name === 'fitpod-cafe-logout') logout = fn;
      }}};
      const store = vm.runInNewContext(source('models/cafeCart.js').replace(/^import .*$/gm,'const MAX_QUANTITY_PER_ITEM = 20;').replace(/^export /gm,'') +
        '\n' + source('store/cafeCartStore.js').replace(/^import .*$/gm,'').replace(/^export /gm,'') +
        '\ncafeCartStore',context);
      if (native) await store.restore(id);
      return store;
    }
    const a = await start('customer-a');
    a.addItem({id:'tea',name:'Tea',price:150,isAvailable:true},2);
    await a.save({paymentMethod:'wallet',promoCode:'DEMO',pickupAt:'2099-01-01T10:00:00Z',
      orderId:'existing',checkoutKey:'same',paymentReference:'attempt',contactPhone:'excluded',note:'excluded'});
    assert.doesNotMatch(data.get('fitpod.cafe.customer-a'),/excluded/);
    const b = await start('customer-b');
    assert.equal(b.getSnapshot().length,0);
    assert.equal(b.draft().orderId,undefined);
    const again = await start('customer-a');
    assert.equal(again.getSnapshot()[0].quantity,2);
    assert.equal(again.draft().checkoutKey,'same');
    assert.equal(again.draft().paymentReference,'attempt');
    assert.equal(again.draft().paymentMethod,'wallet');
    await again.save({orderId:undefined,pickupAt:'2000-01-01T00:00:00Z'});
    assert.equal(again.draft().pickupAt,undefined);
    if (native) await again.forget(); else logout();
    assert.equal(data.has('fitpod.cafe.customer-a'),false);
  });
}
