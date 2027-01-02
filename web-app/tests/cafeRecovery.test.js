import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { storageHarness as createStorage } from './cafeStorageHarness.js';
import { transformWithOxc } from 'vite';
import { CAFE_ORDER_PATHS } from '../src/customer/features/cafe-storefront/constants/cafeCustomerConfig.js';

test('Mobile ordinary save failure shows a working retry and blocks checkout',async()=>{
  const {start,storage,data} = createStorage(true);
  const store = await start('a');
  const fields = {pickupAt:'2099-01-01T08:00:00Z',checkoutKey:'existing-checkout-001'};
  await store.save(fields);
  assert.equal(store.availability(),'ready');
  const write = storage.setItem;
  storage.setItem = ()=>{throw new Error('Full');};
  const warning = new Promise(resolve=>{
    const unsubscribe = store.subscribe(()=>{
      if (store.availability() === 'unsaved') { unsubscribe(); resolve(); }
    });
  });
  store.remember({promoCode:'TEA',note:'No sugar'});
  await warning;
  assert.equal(store.restoration(),'ready');
  assert.equal(await store.beginSubmission(fields.checkoutKey),null);
  const source = readFileSync(new URL('../../customer-mobile/src/views/components/CafeCartAvailability.js',import.meta.url),'utf8')
    .replace(/^import .*$/gm,'').replace('export default function','function');
  const {code} = await transformWithOxc(source,'availability.jsx',{jsx:{runtime:'classic'}});
  const render = vm.runInNewContext(code + '\nCafeCartAvailability',{
    React:{createElement:(type,props,...children)=>({type,props,children})},
    Text:'Text',View:'View',TouchableOpacity:'Button',cafeCartStore:store,useSyncExternalStore:(_,get)=>get(),
  });
  const notice = render({orders:true});
  assert.match(notice.children[0].children[0],/could not be saved/i);
  const retry = notice.children[1].props.onPress;
  await retry();
  assert.equal(store.availability(),'unsaved');
  storage.setItem = write;
  await retry();
  assert.equal(store.availability(),'ready');
  assert.equal((await start('a')).draft().promoCode,'TEA');
  assert.doesNotMatch(data.get('fitpod.cafe.a'),/No sugar/);
});

test('Mobile failed save retry preserves newly discovered recovery',async()=>{
  const {start,storage,data} = createStorage(true);
  const store = await start('a');
  storage.setItem = ()=>{throw new Error('Full');};
  await assert.rejects(store.save({promoCode:'TEA'}),/Full/);
  const marker = JSON.stringify({lines:[],checkoutKey:'protected-checkout',unresolved:true});
  data.set('fitpod.cafe.a',marker);
  const read = storage.getItem;
  storage.getItem = ()=>{throw new Error('Unavailable');};
  await store.retrySave();
  assert.equal(store.availability(),'unsaved');
  storage.getItem = read;
  await store.retrySave();
  assert.equal(store.unresolvedKey(),'protected-checkout');
  assert.equal(data.get('fitpod.cafe.a'),marker);
});

test('Mobile ordinary save cannot replace an externally restored legacy checkout',async()=>{
  const {start,data} = createStorage(true);
  const cart = await start('a');
  await cart.save({promoCode:'OLD'});
  const raw = JSON.stringify({lines:[],checkoutKey:'external-checkout-001'});
  data.set('fitpod.cafe.a',raw);
  await assert.rejects(cart.save({promoCode:'NEW'}));
  await cart.retrySave();
  await cart.restore('a');
  assert.equal(cart.draft().promoCode,'NEW');
  assert.equal(cart.availability(),'unsaved');
  assert.equal(cart.unresolvedKey(),'external-checkout-001');
  assert.equal(data.get('fitpod.cafe.a'),raw);
});

for (const change of ['missing','malformed','external','empty','unverified','unresolved']) {
  test('Mobile persistence retry keeps local edits when storage is ' + change,async()=>{
    const {start,data,storage} = createStorage(true);
    const cart = await start('a');
    const owner = 'fitpod.cafe.a';
    const key = 'external-checkout-001';
    cart.addItem({id:'tea',name:'Tea',price:10,isAvailable:true},2);
    await cart.save({promoCode:'FIRST'});
    const baseline = data.get(owner);
    const write = storage.setItem;
    storage.setItem = ()=>{throw new Error('Full');};
    cart.changeQuantity('tea',1);
    await assert.rejects(cart.save({promoCode:'EDIT',note:'No sugar'}));
    storage.setItem = write;
    if (change === 'missing') data.delete(owner);
    if (change === 'malformed') data.set(owner,'{');
    if (change === 'external') data.set(owner,JSON.stringify({...JSON.parse(baseline),promoCode:'OTHER'}));
    if (change === 'empty') data.set(owner,JSON.stringify({lines:[]}));
    if (change === 'unverified') storage.setItem = ()=>{};
    if (change === 'unresolved') data.set(owner,JSON.stringify({lines:[],checkoutKey:key,unresolved:true}));
    const before = data.get(owner);
    await cart.retrySave();
    assert.equal(cart.availability(),'unsaved');
    assert.equal(cart.getSnapshot()[0].quantity,3);
    assert.equal(cart.draft().promoCode,'EDIT');
    assert.equal(await cart.beginSubmission(key),null);
    assert.equal(data.get(owner),before);
    if (change === 'unresolved') {
      assert.equal(cart.unresolvedKey(),key);
      return;
    }
    storage.setItem = write;
    data.set(owner,baseline);
    await cart.retrySave();
    assert.equal(cart.availability(),'ready');
    assert.doesNotMatch(data.get(owner),/No sugar/);
    const restored = await start('a');
    assert.equal(restored.draft().promoCode,'EDIT');
    assert.equal(restored.getSnapshot()[0].quantity,3);
  });
}

for (const native of [true,false]) {
  const storageHarness = options => createStorage(native,options);

  const key = 'shared-synthetic-checkout-001';
  const fields = {checkoutKey:key,pickupAt:'2099-01-01T08:00:00Z',paymentMethod:'wallet'};
  const orderId = '41c20c71-c0b4-4893-b090-b5e89cd67ea0';
  const item = {id:'tea',name:'Tea',price:150,isAvailable:true};
  const confirmation = {checkoutKey:key,orderId,order:{
    id:orderId,orderNumber:'1',source:'mobile',paymentMethod:'wallet',pickupAt:fields.pickupAt,
    status:'pending',paymentStatus:'PENDING',subtotal:150,discount:0,total:150,
    items:[{menuItemId:'tea',quantity:1,unitPrice:150}],
  }};
  const platform = native ? 'Mobile' : 'Web';

  const savedKey = 'fitpod.cafe.a';
  for (const expired of [false,true]) {
    test(platform + ' unmarked legacy key locked across logout, expired=' + expired,async()=>{
      const {start,data,logout} = storageHarness();
      data.set(savedKey,JSON.stringify({...fields,lines:[{menuItemId:'tea',name:'Tea',quantity:1,unitPrice:150}],
        pickupAt:expired ? '2000-01-01T08:00:00Z' : fields.pickupAt,promoCode:'PRIVATE'}));
      const cart = await start('a');
      assert.equal(cart.unresolvedKey(),key);
      const stale = cart.recovery();
      cart.clear();
      await cart.save({checkoutKey:'replacement-key-123'});
      assert.equal(await cart.beginSubmission(key),null);
      if (native) await cart.forget(); else await logout();
      const minimal = {lines:[],checkoutKey:key,unresolved:true};
      assert.deepEqual(JSON.parse(data.get(savedKey)),minimal);
      const other = await start('b');
      assert.equal(other.unresolvedKey(),null);
      await other.discardUnresolved(stale);
      assert.deepEqual(JSON.parse(data.get(savedKey)),minimal);
      const back = await start('a');
      assert.equal(back.unresolvedKey(),key);
      assert.equal(await back.beginSubmission(key),null);
      assert.equal(back.getSnapshot().length,0);
    });
  }

  test(platform + ' malformed legacy keys block restoration and survive cleanup',async()=>{
    for (const checkoutKey of ['short','X'.repeat(81),'invalid checkout key']) {
      const {start,data,logout} = storageHarness();
      const raw = JSON.stringify({lines:[],checkoutKey});
      data.set(savedKey,raw);
      const cart = await start('a');
      assert.equal(native ? cart.availability() : cart.recovery().problem,'malformed');
      await assert.rejects(cart.save(fields));
      if (native) await cart.forget(); else await logout();
      assert.equal(data.get(savedKey),raw);
    }
  });

  test(platform + ' logout minimizes legacy recovery and isolates the next customer',async()=>{
    const {start,data,logout} = storageHarness();
    data.set(savedKey,JSON.stringify({...fields,lines:[],promoCode:'PRIVATE',unresolved:true}));
    const cart = await start('a');
    data.delete('fitpod_user');
    if (native) await cart.forget(); else await logout();
    const minimal = {lines:[],checkoutKey:key,unresolved:true};
    assert.deepEqual(JSON.parse(data.get(savedKey)),minimal);
    const other = await start('b');
    assert.equal(other.recovery(),null);
    await other.save({...fields,checkoutKey:'different'});
    const back = await start('a');
    back.clear();
    assert.equal(back.unresolvedKey(),key);
    assert.equal(await back.beginSubmission(key),null);
    assert.deepEqual(JSON.parse(data.get(savedKey)),minimal);
  });

  test(platform + ' failed logout minimization never deletes the original record',async()=>{
    const {start,storage,data,logout} = storageHarness();
    const cart = await start('a');
    cart.addItem(item);
    await cart.save({...fields,unresolved:true});
    const saved = data.get(savedKey);
    const write = storage.setItem;
    storage.setItem = ()=>{throw new Error('Unavailable');};
    if (native) await cart.forget(); else await logout();
    assert.equal(data.get(savedKey),saved);
    storage.setItem = write;
    assert.equal((await start('a')).unresolvedKey(),key);
  });

  test(platform + ' retry distinguishes unavailable storage from damaged data',async()=>{
    const {start,storage,data,logout} = storageHarness();
    const legacy = JSON.stringify({...fields,lines:[],unresolved:true});
    data.set(savedKey,legacy);
    const read = storage.getItem;
    storage.getItem = name=>{ if (name === savedKey) throw new Error(); return read(name); };
    const cart = await start('a');
    const problem = ()=>native ? cart.availability() : cart.recovery().problem;
    assert.equal(problem(),'unavailable');
    await cart.retryRestore();
    assert.equal(problem(),'unavailable');
    storage.getItem = read;
    await cart.retryRestore();
    assert.equal(cart.unresolvedKey(),key);
    assert.equal(data.get(savedKey),legacy);
    data.set(savedKey,'{');
    const broken = await start('a');
    await broken.retryRestore();
    assert.equal(native ? broken.availability() : broken.recovery().problem,'malformed');
    if (native) await broken.forget(); else await logout();
    assert.equal(data.get(savedKey),'{');
  });

  test(platform + ' direct completion rejects invalid confirmation',async()=>{
    const {start} = storageHarness();
    const store = await start('a');
    store.addItem(item);
    await store.save(fields);
    const finish = await store.beginSubmission(key);
    await finish({...confirmation,order:{...confirmation.order,status:'unknown'}});
    assert.equal((await start('a')).unresolvedKey(),key);
  });

  test(platform + ' incomplete completion keeps durable protection and isolates customers',async()=>{
    const {start} = storageHarness();
    const cart = await start('a');
    await cart.save(fields);
    const complete = await cart.beginSubmission(key);
    await complete({});
    assert.equal(cart.unresolvedKey(),key);
    const other = await start('b');
    other.addItem(item);
    await other.save(fields);
    const done = await other.beginSubmission(key);
    await done(confirmation);
    assert.equal(other.draft().orderId,orderId);
    assert.equal((await start('a')).unresolvedKey(),key);
  });

  test(platform + ' malformed saved recovery data cannot be overwritten',async()=>{
    for (const raw of ['{','null','{"lines":[],"unresolved":true}','{"lines":[],"checkoutKey":42}']) {
      const {start,data} = storageHarness();
      data.set('fitpod.cafe.a',raw);
      const cart = await start('a');
      if (native) assert.equal(cart.restoration(),'failed');
      cart.addItem({id:'tea',name:'Tea',price:100,isAvailable:true});
      await assert.rejects(cart.save(fields));
      assert.equal(await cart.beginSubmission(key),null);
      assert.equal(data.get('fitpod.cafe.a'),raw);
    }
  });

  test(platform + ' failed confirmed discard preserves customer recovery',async()=>{
    const {start,data,storage} = storageHarness();
    const cart = await start('a');
    await cart.save({...fields,unresolved:true});
    const before = data.get('fitpod.cafe.a');
    storage.setItem = ()=>{throw new Error('Storage unavailable');};
    await cart.discardUnresolved(cart.recovery());
    assert.equal(cart.unresolvedKey(),key);
    assert.equal(cart.recovery().failed,true);
    assert.equal(data.get('fitpod.cafe.a'),before);
  });

  if (!native) {
    for (const mode of ['sync','event','validation']) {
      test('Web runtime corruption preserves cart through ' + mode,async()=>{
        const {start,data,storageEvent} = storageHarness();
        const cart = await start('a');
        cart.addItem(item);
        await cart.save({...fields,promoCode:'TEA'});
        const before = data.get(savedKey);
        const lines = cart.getSnapshot();
        const pending = mode === 'validation' ? cart.save({promoCode:'TEA'}) : null;
        data.set(savedKey,mode === 'event' ? '{"lines":42}' : '{');
        if (mode === 'event') storageEvent(savedKey);
        if (pending) await assert.rejects(pending);
        cart.clear();
        assert.equal(cart.recovery().problem,'malformed');
        await assert.rejects(cart.save({checkoutKey:'new-checkout-001'}));
        assert.equal(await cart.beginSubmission(key),null);
        data.delete(savedKey);
        cart.retryRestore();
        assert.equal(cart.recovery().problem,'changed');
        assert.equal(cart.getSnapshot(),lines);
        assert.equal(cart.draft().promoCode,'TEA');
        assert.equal(cart.draft().checkoutKey,key);
        data.set(savedKey,before);
        cart.retryRestore();
        assert.equal(cart.recovery(),null);
        assert.equal(cart.getSnapshot(),lines);
        assert.equal(data.get(savedKey),before);
      });
    }

    test('Web corrupt storage cannot discard or replace a protected key during retry',async()=>{
      const {start,data,storageEvent} = storageHarness();
      const cart = await start('a');
      await cart.save({...fields,unresolved:true});
      const marker = data.get(savedKey);
      const expected = cart.recovery();
      data.set(savedKey,'{');
      storageEvent(savedKey);
      assert.equal(cart.recovery().problem,'malformed');
      await cart.discardUnresolved(expected);
      data.set(savedKey,'{"lines":[]}');
      cart.retryRestore();
      assert.equal(cart.unresolvedKey(),key);
      assert.ok(cart.recovery().problem);
      data.set(savedKey,marker);
      cart.retryRestore();
      assert.equal(cart.unresolvedKey(),key);
      assert.equal(cart.recovery().problem,undefined);
    });

    test('Web discard reports busy without queuing deletion',async()=>{
      const {start} = storageHarness();
      const cart = await start('a');
      await cart.save(fields);
      const finish = await cart.beginSubmission(key);
      const other = await start('a');
      assert.equal(await other.discardUnresolved(other.recovery()),'busy');
      assert.equal(other.recovery().busy,true);
      await finish();
      assert.equal((await start('a')).unresolvedKey(),key);
    });

    test('Web storage read failure during submission preserves the session lock', async () => {
      const {start,storage} = storageHarness();
      const cart = await start('a');
      await cart.save(fields);
      const finish = await cart.beginSubmission(key);
      storage.getItem = () => { throw new Error('Storage blocked'); };
      await assert.rejects(finish({checkoutKey:key,unresolved:true}),/Cannot verify cart owner/);
      assert.equal(cart.recovery().failed,true);
      cart.clear();
      assert.equal(cart.unresolvedKey(),key);
      assert.equal(await cart.beginSubmission(key),null);
    });

    test('Web tabs serialize submission and reject queued writes without storage events', async () => {
      const {start} = storageHarness();
      const first = await start('a');
      first.addItem({id:'tea',name:'Tea',price:150,isAvailable:true});
      await first.save(fields);
      const second = await start('a');
      const third = await start('a');
      const finish = await first.beginSubmission(key);
      assert.equal(await second.beginSubmission(key),null);
      const queued = second.save({checkoutKey:'replacement'});
      await finish({checkoutKey:key,unresolved:true});
      await assert.rejects(queued,/Cart changed/);
      assert.equal(second.unresolvedKey(),key);
      await assert.rejects(third.save({checkoutKey:undefined}),/Cart changed/);
      third.clear();
      assert.equal(third.unresolvedKey(),key);
      assert.equal(await third.beginSubmission(key),null);
      const restored = await start('a');
      assert.equal(restored.unresolvedKey(),key);
      assert.equal(restored.getSnapshot().length,1);
      assert.equal(restored.recovery().failed,false);
    });

    test('Web normal checkout publishes order identity before releasing ownership', async () => {
      const {start} = storageHarness();
      const first = await start('a');
      first.addItem(item);
      await first.save(fields);
      const other = await start('a');
      const finish = await first.beginSubmission(key);
      await finish(confirmation);
      assert.equal(await other.beginSubmission(key),null);
      assert.equal(other.draft().orderId,orderId);
    });

    test('Web refuses submission without exclusive coordination', async () => {
      const {start,data} = storageHarness({noLocks:true});
      const store = await start('a');
      store.addItem({id:'tea',name:'Tea',price:150,isAvailable:true});
      assert.equal(store.getSnapshot().length,1);
      await assert.rejects(store.save(fields),/coordination unavailable/);
      assert.equal(await store.beginSubmission(key),null);
      assert.equal(data.has('fitpod.cafe.a'),false);
    });
  }

  test(platform + ' failed conflict write leaves the pre-submission marker across restart', async () => {
    const {start,storage} = storageHarness();
    const cart = await start('a');
    cart.addItem({id:'tea',name:'Tea',price:150,isAvailable:true});
    await cart.save(fields);
    const finish = await cart.beginSubmission(key);
    const write = storage.setItem;
    storage.setItem = () => { throw new Error('Storage full'); };
    const conflict = {checkoutKey:key,unresolved:true};
    await assert.rejects(finish(conflict),/Storage full/);
    assert.equal(cart.recovery().failed,true);
    cart.clear();
    cart.remember({promoCode:'NEW',checkoutKey:undefined,paymentMethod:'online'});
    assert.equal(cart.getSnapshot().length,1);
    assert.equal(cart.unresolvedKey(),key);
    assert.equal(cart.draft().paymentMethod,'wallet');
    assert.equal(cart.draft().promoCode,undefined);
    assert.equal(await cart.beginSubmission(key),null);
    storage.setItem = write;
    const restarted = await start('a');
    assert.equal(restarted.draft().checkoutKey,key);
    assert.equal(restarted.unresolvedKey(),key);
    assert.equal(await restarted.beginSubmission(key),null);
  });

  test(platform + ' discard requires the original customer and checkout even for identical IDs', async () => {
    const {start,data} = storageHarness();
    const cart = await start('a');
    await cart.save({...fields,unresolved:true});
    const outstanding = cart.recovery();
    const other = await start('b');
    other.addItem({id:'tea',name:'Tea',price:150,isAvailable:true});
    await other.save({...fields,unresolved:true});
    if (native) await cart.restore('b');
    const active = cart.recovery();
    assert.equal(active.checkoutKey,outstanding.checkoutKey);
    assert.notEqual(active.scope,outstanding.scope);
    const before = data.get('fitpod.cafe.b');
    for (const stale of [undefined,{},outstanding,{...active,scope:null},{...active,checkoutKey:'stale'}]) {
      await cart.discardUnresolved(stale);
      assert.equal(cart.unresolvedKey(),key);
      assert.equal(cart.getSnapshot().length,1);
      assert.equal(data.get('fitpod.cafe.b'),before);
    }
    await cart.discardUnresolved(active);
    assert.equal(cart.unresolvedKey(),null);
    assert.equal((await start('a')).unresolvedKey(),key);
  });

  test((native ? 'Mobile' : 'Web') + ' interrupted checkout with kitchen note restores only durable fields', async () => {
    const {start,data} = storageHarness();
    const cart = await start('customer-a');
    cart.addItem({id:'tea',name:'Tea',price:150,isAvailable:true},2);
    const fields = {pickupAt:'2099-01-01T08:00:00Z',paymentMethod:'wallet',
      promoCode:'DEMO',checkoutKey:'existing-checkout-001'};
    await cart.save({...fields,note:'No sugar'});
    assert.doesNotMatch(data.get('fitpod.cafe.customer-a'),/No sugar/);
    const restored = await start('customer-a');
    assert.equal(restored.getSnapshot().length,1);
    assert.deepEqual({...restored.getSnapshot()[0]},
      {menuItemId:'tea',name:'Tea',quantity:2,unitPrice:150});
    for (const [key,value] of Object.entries(fields)) assert.equal(restored.draft()[key],value);
    assert.equal(restored.draft().orderId,undefined);
    assert.equal(restored.draft().note,undefined);
    // The review hook saves the recovered draft again before retrying creation.
    await restored.save(restored.draft());
    const persisted = JSON.parse(data.get('fitpod.cafe.customer-a'));
    assert.equal(persisted.checkoutKey,fields.checkoutKey);
    assert.equal(Object.hasOwn(persisted,'note'),false);
    assert.equal(Object.hasOwn(persisted,'orderId'),false);
  });

  test((native ? 'Mobile' : 'Web') + ' unresolved checkout survives expiry, edits and My Orders navigation', async () => {
    const {start,data} = storageHarness();
    const cart = await start('customer-a');
    const key = 'existing-checkout-001';
    cart.addItem({id:'tea',name:'Tea',price:150,isAvailable:true},2);
    await cart.save({checkoutKey:key,pickupAt:'2099-01-01T08:00:00Z'});
    const release = await cart.beginSubmission(key);
    assert.equal(await cart.beginSubmission(key),null);
    cart.clear();
    cart.remember({checkoutKey:undefined});
    assert.equal(cart.draft().checkoutKey,key);
    assert.equal(cart.getSnapshot().length,1);
    await release({rejectedBeforeCreation:true});
    await cart.save({checkoutKey:key,unresolved:true,paymentMethod:'wallet',promoCode:'DEMO',
      pickupAt:'2000-01-01T08:00:00Z',note:'No sugar'});
    const store = await start('customer-a');
    assert.equal(store.unresolvedKey(),key);
    const original = store.getSnapshot();
    store.changeQuantity('tea',1);
    store.removeItem('tea');
    store.addItem({id:'coffee',name:'Coffee',price:200,isAvailable:true});
    store.clear();
    store.remember({paymentMethod:'online',checkoutKey:undefined});
    await store.save({pickupAt:'2099-01-01T08:00:00Z',checkoutKey:'replacement',unresolved:false});
    assert.equal(store.getSnapshot(),original);
    assert.equal(store.draft().paymentMethod,'wallet');
    assert.equal(store.draft().pickupAt,'2000-01-01T08:00:00Z');
    assert.equal(store.unresolvedKey(),key);
    assert.doesNotMatch(data.get('fitpod.cafe.customer-a'),/No sugar/);

    // Execute the actual recovery controls with navigation and confirmation doubles.
    const path = native ? '../../customer-mobile/src/views/components/CafeCheckoutRecovery.js'
      : '../src/customer/features/cafe-storefront/views/components/CafeCheckoutRecovery.jsx';
    const source = readFileSync(new URL(path,import.meta.url),'utf8')
      .replace(/^import .*$/gm,'').replace('export default function','function');
    const {code} = await transformWithOxc(source,'recovery.jsx',{jsx:{runtime:'classic'}});
    const controls = [];
    const visits = [];
    let confirm;
    const render = vm.runInNewContext(code + '\nCafeCheckoutRecovery',{
      React:{createElement(type,props) {
        if (props?.onPress || props?.onClick || props?.to) controls.push(props);
      }},
      Text:'Text',View:'View',SafeAreaView:'SafeAreaView',ScreenHeader:'Header',
      Link:'Link',TouchableOpacity:'Button',COLORS:{},CAFE_ORDER_PATHS,
      recoveryWarning:'warning',cafeCartStore:store,useSyncExternalStore:(_,get)=>get(),
      window:{confirm:()=>false},Alert:{alert:(_title,_body,buttons)=>{confirm=buttons[1].onPress;}},
    });
    const navigation = {navigate:route=>visits.push(route)};
    render({navigation});
    assert.equal(controls.length,1);
    if (native) controls.pop().onPress();
    else visits.push(controls.pop().to);
    assert.deepEqual(visits,[native ? 'CafeOrders' : '/cafe-order/orders']);
    render({navigation,orders:true,canDiscard:false});
    assert.equal(controls.length,0);
    render({navigation,orders:true,canDiscard:true});
    const discard = controls.pop();
    (discard.onClick || discard.onPress)();
    assert.equal(store.unresolvedKey(),key);
    assert.equal((await start('customer-a')).unresolvedKey(),key);
    await store.discardUnresolved({...store.recovery(),checkoutKey:'stale-key'});
    assert.equal(store.unresolvedKey(),key);
    if (native) await confirm();
    else await store.discardUnresolved(store.recovery());
    assert.equal(store.getSnapshot().length,0);
    assert.equal((await start('customer-a')).unresolvedKey(),null);
  });

  test((native ? 'Mobile' : 'Web') + ' cart restart, expiration, logout and isolation', async () => {
    const {start,data,logout} = storageHarness();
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
    if (native) await again.forget(); else await logout();
    assert.equal(data.has('fitpod.cafe.customer-a'),false);
  });
}
