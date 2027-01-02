// Mocked UI logic only. Execute both real checkout hooks with isolated hook cells and API doubles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createCafeOrderApi as webApi } from '../src/shared/services/cafe/cafeOrderApi.js';
import mobileApi from '../../customer-mobile/src/services/cafeOrderApi.cjs';
import { storageHarness } from './cafeStorageHarness.js';

const orderId = '41c20c71-c0b4-4893-b090-b5e89cd67ea0';
function mount(platform, method = 'wallet', recovery) {
  const file = platform === 'web'
    ? '../src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js'
    : '../../customer-mobile/src/viewmodels/useCafeReviewPaymentViewModel.js';
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    .replace(/^import .*;$/gm,'').replace('export default function', 'function').replaceAll('export const recovery','const recovery');
  const cells = [];
  let cursor = 0;
  const draft = recovery?.draft ?? { pickupAt:'2030-01-01T08:00:00Z', paymentMethod:method };
  const lines = [{ menuItemId:'tea', quantity:2, unitPrice:10 }];
  const state = { calls:0, paidItems:0, reads:0, creates:0, opens:0 };
  const order = { ...draft, id:orderId, orderNumber:'1001', source:'mobile', subtotal:250, discount:0, total:250, items:lines.map(line=>({...line,unitPrice:125})), status:'pending',
    paymentReference:null, paymentStatus:'PENDING' };
  const funds = { balance: 500, isLoading:false, loadWallet(){}, refreshActivity(){} };
  const api = {
    async createCustomerOrder(input) {
      state.creates++;
      order.paymentMethod = input.paymentMethod;
      state.key = input.checkoutKey;
      if (recovery) return recovery.create(input, order);
      if (state.lostQuote) throw new Error();
      state.sentPrice = input.items[0].unitPrice;
      return {...order};
    },
    async payment(id, previous, action, contactPhone) {
      state.contactPhone = contactPhone;
      if (state.rejection) throw Object.assign(new Error('private diagnostic'), {code:state.rejection});
      state.calls++;
      state.action = action;
      state.previous = previous;
      if (state.offline) throw new Error();
      return method === 'online' ? {checkout:{}} : {state:'PAID'};
    },
    async getCustomerOrder() {
      state.reads++;
      if (state.offline) throw new Error();
      return {...order};
    },
  };
  const context = {
    api, draft: recovery ? recovery.params : draft, funds,
    useState(initial) {
      const i = cursor++;
      if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial;
      return [cells[i], value => { cells[i] = value; }];
    },
    useRef(initial) { const i = cursor++; return cells[i] ??= {current:initial}; },
    cafeCartStore: recovery?.store ?? {
      validQuote:vm.runInNewContext(readFileSync(new URL(file.replace('viewmodels/useCafeReviewPaymentViewModel','store/cafeCartStore'),import.meta.url),'utf8')
        .replace(/^import .*$/gm,'').replace(/^export /gm,'') + '\ncafeCartStore.validQuote'),
      availability:()=> 'ready',
      withCurrentQuote:async (_lines,_id,run)=>{await run(fn=>fn());return true;},
      beginSubmission:()=>fields=>fields && context.cafeCartStore.save(fields),
      recovery:()=>({failed:state.failed}),
      draft:()=>draft, remember:data=>Object.assign(draft,data),
      async save(data) {
        Object.assign(draft,data);
        if (data.unresolved && recovery?.failWrite) {
          state.failed = true;
          throw new Error('Storage unavailable');
        }
      },
      clear(){state.paidItems=2;}, getSnapshot:()=>lines, changeQuantity:(_,qty)=>{state.paidItems -= qty;},
    },
    cafeCheckoutStore: { get:()=>recovery?.params ?? draft, clear(){} },
    calculateCartTotal:()=>20, countCartItems:()=>2,
    setTimeout:fn=>fn(), window:{open:()=>({close(){}})},
    require:()=>({NativeModules:{PayhereOfficial:true}}),
    openCheckout:()=>state.opens++, openPayHere:async()=>state.opens++,
  };
  const render = vm.runInNewContext(source + '\n() => useCafeReviewPaymentViewModel(' + (platform === 'web' ? 'funds' : 'draft, funds') + ')', context);
  return { api, state, order, funds, restart:()=>{cells.length=0;}, view:()=>{cursor=0;return render();} };
}

const savedCart = 'fitpod.cafe.customer-a';
const pickupAt = '2099-01-01T08:00:00Z';
async function realCheckout(platform, create, method = 'wallet') {
  const harness = storageHarness(platform === 'mobile');
  const store = await harness.start('customer-a');
  store.addItem({id:'tea',name:'Tea',price:125,isAvailable:true},2);
  const params = {pickupAt,paymentMethod:method,note:'No sugar'};
  await store.save(params);
  const hook = mount(platform,method,{store,params,draft:store.draft(),create});
  return {...harness,store,...hook};
}

for (const platform of ['web','mobile']) {
  const native = platform === 'mobile';
  for (const [scenario,price,subtotal,discount,total,valid,quantity = 2] of [
    ['mismatched lines',1,250,0,250,false],
    ['backend price supersedes cart',12.25,24.5,1.15,23.35,true],
    ['exact decimal strings','0.10','0.20','0.01','0.19',true],
    ['sub-cent price sums to cents',1.005,2.01,0,2.01,true],
    ['fractional cent rounded up',1.004,2.01,0,2.01,false],
    ['fractional subtotal',1.004,2.008,0,2.008,false],
    ['fractional discount',1,2,0.001,2,false],
    ['unsafe quantity',1,2,0,2,false,Number.MAX_SAFE_INTEGER + 1],
    ['negative price',-1,2,0,2,false],
    ['nonfinite price',Infinity,2,0,2,false],
    ['boolean price',true,2,0,2,false],
    ['lossy decimal string','1.00000000000000001',2,0,2,false],
  ]) {
    test(platform + ' mapped checkout arithmetic: ' + scenario,async()=>{
      const h = await realCheckout(platform,(input,order)=>{
        const dto = {...order,subtotal,discount,total,items:[{menuItemId:'tea',quantity,unitPrice:price}]};
        const api = (native ? mobileApi.createCafeOrderApi : webApi)(async()=>({data:{success:true,data:dto}}));
        return api.createCustomerOrder(input);
      });
      assert.equal(await h.view().confirmOrder(),null);
      assert.equal(h.view().quoted,valid);
      assert.equal(h.state.calls,0);
      assert.equal(h.state.creates,1);
      const fresh = await h.start('customer-a');
      assert.equal(fresh.unresolvedKey(),valid ? null : h.state.key);
      assert.equal(fresh.draft().orderId,valid ? orderId : undefined);
    });
  }
  for (const change of ['switch','logout','checkout','unresolved','unreadable','unchanged']) {
    test(platform + ' delayed provider response with ' + change,async()=>{
      const h = await realCheckout(platform,(_input,order)=>order,'online');
      await h.view().confirmOrder();
      assert.equal(h.view().quoted,true);
      let respond, entered;
      const started = new Promise(resolve=>{ entered = resolve; });
      h.api.payment = () => new Promise(resolve=>{ respond = resolve; entered(); });
      const pending = h.view().confirmOrder();
      await started;
      let cleanup;
      if (change === 'switch') {
        if (native) await h.store.restore('customer-b');
        else await h.start('customer-b');
        h.store.addItem({id:'coffee',name:'Coffee',price:120,isAvailable:true});
        await h.store.save({pickupAt,promoCode:'OTHER'});
      } else if (change === 'logout') {
        cleanup = native ? h.store.forget() : h.logout();
        h.data.delete('fitpod_user');
      } else if (change === 'unreadable') {
        h.storage.getItem = ()=>{throw new Error('Unavailable');};
      } else if (change !== 'unchanged') {
        const saved = JSON.parse(h.data.get(savedCart));
        if (change === 'checkout') saved.checkoutKey = 'replacement-checkout';
        else saved.unresolved = true;
        h.data.set(savedCart,JSON.stringify(saved));
      }
      const before = new Map(h.data);
      respond({checkout:{}});
      assert.equal(await pending,null);
      await cleanup;
      assert.equal(h.state.opens,change === 'unchanged' ? 1 : 0);
      assert.equal(h.state.creates,1);
      if (change !== 'unchanged') {
        assert.match(h.view().error,/My Orders/i);
        assert.equal(h.state.reads,0);
        if (change !== 'logout') assert.deepEqual(h.data,before);
      }
    });
  }

  test(platform + ' logout during creation retains the original checkout',async()=>{
    let respond, entered;
    const started = new Promise(resolve=>{ entered = resolve; });
    const h = await realCheckout(platform,()=>new Promise(resolve=>{ respond = resolve; entered(); }));
    const pending = h.view().confirmOrder();
    await started;
    const cleanup = native ? h.store.forget() : h.logout();
    h.data.delete('fitpod_user');
    assert.equal(JSON.parse(h.data.get(savedCart)).unresolved,true);
    respond(h.order);
    await pending;
    await cleanup;
    const restored = await h.start('customer-a');
    assert.equal(restored.unresolvedKey(),h.state.key);
    assert.equal(restored.getSnapshot().length,0);
    assert.equal(h.state.creates,1);
    assert.equal(h.state.calls,0);
  });

  for (const [name,patch] of Object.entries({
    uuid:{id:'41c20c71-c0b4-4893-b090-b5e89cd67eaz'}, status:{status:'unknown'},
    customer:{customerId:'customer-b'}, missing:{orderNumber:undefined}, amount:{total:NaN}, discount:{discount:-1},
    identity:{items:[{menuItemId:'coffee',quantity:2,unitPrice:125}]},
    pickup:{pickupAt:'2099-01-01T09:00:00Z'}, method:{paymentMethod:'online'},
    malformed:{id:'invalid-id',status:'unknown',items:[]},
  })) {
    test(platform + ' ambiguous order retains marker for ' + name,async()=>{
      const h = await realCheckout(platform,(_input,order)=>({...order,...patch}));
      await h.view().confirmOrder();
      await h.view().confirmOrder();
      assert.equal(h.view().quoted,false);
      assert.equal(h.state.creates,1);
      assert.equal(h.state.calls,0);
      assert.equal((await h.start('customer-a')).unresolvedKey(),h.state.key);
    });
  }
}

test('web corrupt durable quote blocks provider and preserves saved identity',async()=>{
  const h = await realCheckout('web',(_input,order)=>order,'online');
  await h.view().confirmOrder();
  const quote = h.store.draft();
  h.data.set(savedCart,'{');
  await h.view().confirmOrder();
  assert.equal(h.store.recovery().problem,'malformed');
  assert.equal(h.store.draft(),quote);
  assert.equal(h.state.calls,0);
  assert.equal(h.state.opens,0);
  assert.equal(h.state.creates,1);
});

test('mobile failed restore blocks the real checkout hook until a safe read succeeds',async()=>{
  const {start,storage,data} = storageHarness(true);
  const original = await start('customer-a');
  original.addItem({id:'tea',name:'Tea',price:125,isAvailable:true});
  await original.save({checkoutKey:'protected-checkout',unresolved:true,pickupAt,note:'No sugar'});
  const before = data.get(savedCart);
  const read = storage.getItem;
  storage.getItem = ()=>{throw new Error('Unavailable');};
  const store = await start('customer-a');
  assert.equal(store.restoration(),'failed');
  store.addItem({id:'coffee',name:'Coffee',price:100,isAvailable:true});
  store.clear();
  await assert.rejects(store.save({checkoutKey:'replacement'}),/unavailable/);
  assert.equal(await store.beginSubmission('replacement'),null);
  const {view,state} = mount('mobile','wallet',{store,params:{pickupAt,paymentMethod:'wallet'}});
  await view().confirmOrder();
  assert.equal(state.creates,0);
  assert.equal(state.calls,0);
  assert.equal(data.get(savedCart),before);
  assert.doesNotMatch(before,/No sugar/);
  storage.getItem = read;
  await store.retryRestore();
  assert.equal(store.restoration(),'ready');
  assert.equal(store.unresolvedKey(),'protected-checkout');
  assert.equal(store.getSnapshot()[0].menuItemId,'tea');
});

test('web pending request survives failed conflict write and blocks queued replacement',async()=>{
  let respond;
  let sent;
  const started = new Promise(resolve=>{sent=resolve;});
  const {start,storage,store,data,view,state} = await realCheckout('web', input=>{
    sent(input.checkoutKey);
    return new Promise((_resolve,reject)=>{respond=reject;});
  });
  const stale = await start('customer-a');
  const request = view().confirmOrder();
  const key = await started;
  assert.ok(key);
  assert.equal(JSON.parse(data.get(savedCart)).unresolved,true);
  assert.equal((await start('customer-a')).unresolvedKey(),key);
  const queued = stale.save({checkoutKey:'replacement'});
  const write = storage.setItem;
  storage.setItem = ()=>{
    storage.setItem = write;
    throw new Error('Storage full');
  };
  respond(Object.assign(new Error('Cart changed. Start a new checkout.'),{status:409}));
  await request;
  await assert.rejects(queued,/Cart changed/);
  assert.equal(stale.unresolvedKey(),key);
  assert.equal(await stale.beginSubmission('replacement'),null);
  assert.equal(store.recovery().failed,true);
  assert.equal(state.creates,1);
  assert.equal(state.calls,0);
  assert.equal(JSON.parse(data.get(savedCart)).checkoutKey,key);
});

test('web stale quote cannot hand off after another tab enters recovery without events', async()=>{
  const {start,view,state} = await realCheckout('web',(_input,order)=>order);
  await view().confirmOrder();
  assert.equal(view().quoted,true);
  const other = await start('customer-a');
  other.changeQuantity('tea',1);
  await other.save({checkoutKey:'other-checkout-001',pickupAt});
  const finish = await other.beginSubmission('other-checkout-001');
  await finish();
  await view().confirmOrder();
  assert.match(view().error,/My Orders/i);
  assert.equal(state.calls,0);
  assert.equal(state.opens,0);
  assert.equal(state.creates,1);
});

test('web unreadable durable state blocks quoted handoff',async()=>{
  const {storage,view,state} = await realCheckout('web',(_input,order)=>order);
  await view().confirmOrder();
  assert.equal(view().quoted,true);
  storage.getItem = ()=>{throw new Error('Read failed');};
  await view().confirmOrder();
  assert.equal(state.calls,0);
  assert.match(view().error,/Do not retry.*My Orders/i);
});

test('web current durable quote still reaches the mocked boundary on explicit confirmation',async()=>{
  const {view,state} = await realCheckout('web',(_input,order)=>order);
  await view().confirmOrder();
  assert.equal(state.calls,0);
  await view().confirmOrder();
  assert.equal(state.calls,1);
});

for (const platform of ['web','mobile']) {
  test(platform + ' marker write failure prevents the creation call', async()=>{
    const {storage,view,state} = await realCheckout(platform,(_input,order)=>order);
    const write = storage.setItem;
    let failed = false;
    storage.setItem = (k,v)=>{
      if (JSON.parse(v).unresolved) { failed=true; throw new Error('Storage full'); }
      write(k,v);
    };
    await view().confirmOrder();
    assert.equal(failed,true);
    assert.equal(state.creates,0);
    assert.equal(state.calls,0);
    assert.match(view().error,/My orders/i);
  });

  for (const outcome of ['timeout','missing','incomplete','unknown conflict']) {
    test(platform + ' real store retains unresolved identity after ' + outcome,async()=>{
      let sent;
      const {view,state,store,data,start} = await realCheckout(platform,()=>{
        sent = JSON.parse(data.get(savedCart));
        if (outcome==='timeout') throw new Error('Network timeout');
        if (outcome==='unknown conflict') throw Object.assign(new Error('Unknown'),{status:409});
        if (outcome==='incomplete') return {id:'incomplete'};
      });
      await view().confirmOrder();
      assert.equal(sent.unresolved,true);
      assert.equal(sent.checkoutKey,state.key);
      assert.doesNotMatch(data.get(savedCart),/No sugar/);
      assert.equal(store.unresolvedKey(),state.key);
      await view().confirmOrder();
      assert.equal(state.creates,1);
      assert.equal(state.calls,0);
      const fresh = await start('customer-a');
      assert.equal(fresh.unresolvedKey(),state.key);
      assert.equal(await fresh.beginSubmission(state.key),null);
    });
  }

  test(platform + ' known pickup rejection releases only after the marker is cleared',async()=>{
    const {view,store,data,state} = await realCheckout(platform,()=>{
      throw Object.assign(new Error('Choose a future pickup time.'),{status:409});
    });
    await view().confirmOrder();
    assert.equal(state.creates,1);
    assert.equal(store.unresolvedKey(),null);
    assert.equal(JSON.parse(data.get(savedCart)).unresolved,undefined);
    assert.equal(view().canConfirm,true);
  });
  test(platform + ' warns against retry when recovery cannot be persisted', async () => {
    const draft = {checkoutKey:'existing-checkout-001',pickupAt:'2099-01-01T08:00:00Z',paymentMethod:'wallet'};
    const {view,state} = mount(platform,'wallet',{draft,failWrite:true,create(){
      throw Object.assign(new Error('Cart changed. Start a new checkout.'),{status:409});
    }});
    await view().confirmOrder();
    view().setPromoCode('OTHER');
    view().selectMethod('online');
    await view().confirmOrder();
    assert.match(view().error,/could not reliably save.*do not retry.*My Orders/i);
    assert.equal(view().locked,true);
    assert.equal(view().canConfirm,false);
    assert.equal(draft.checkoutKey,'existing-checkout-001');
    assert.equal(state.creates,1);
    assert.equal(state.calls,0);
    assert.equal(state.opens,0);
  });
  for (const resume of [false,true]) {
    test(platform + ' rejected paid order cannot enter order-received ' +
      (resume ? 'after restart' : 'during verification'), async () => {
      const {state,order,view,restart} = mount(platform);
      await view().confirmOrder();
      Object.assign(order, {
        status:'rejected', paymentStatus:'PAID', paymentReference:'CW-'+'a'.repeat(32),
        paidAt:'2026-12-22T12:00:00Z',
      });
      if (resume) restart();
      const result = await view().confirmOrder();
      assert.equal(state.reads,1);
      assert.equal(state.creates,1);
      assert.equal(state.calls,resume ? 0 : 1);
      assert.equal(state.opens,0);
      // Both review screens navigate to order-received on any truthy result.
      assert.ok(!result, 'Rejected order must not trigger success navigation');
    });
  }

  for (const note of ['No sugar','']) {
    test(platform + ' interrupted checkout with ' + (note ? 'kitchen note' : 'empty note') +
      ' after cold restart', async () => {
      const records = new Map();
      const requests = [];
      let conflict;
      function create(input, order) {
        const {checkoutKey,note,...fields} = structuredClone(input);
        const payload = {...fields,notes:note?.trim() || null};
        requests.push({checkoutKey,payload});
        if (!records.size) {
          records.set(checkoutKey,{payload,order:{...order}});
          throw new Error('Lost creation response');
        }
        const existing = records.get(checkoutKey);
        if (!existing) throw new Error('Unexpected replacement checkout identifier');
        if (JSON.stringify(existing.payload) !== JSON.stringify(payload)) {
          conflict = Object.assign(new Error('Cart changed. Start a new checkout.'),{status:409});
          throw conflict;
        }
        return existing.order;
      }

      // Only the saved cart survives. Screen params and web kitchen notes are transient.
      const draft = {pickupAt:'2099-01-01T08:00:00Z',paymentMethod:'wallet'};
      const first = mount(platform,'wallet',{draft,params:{...draft,note},create});
      await first.view().confirmOrder();
      assert.equal(records.size,1);
      assert.equal(requests[0].payload.notes,note || null);
      assert.ok(draft.checkoutKey);
      assert.equal(draft.orderId,undefined);
      assert.equal(draft.unresolved,true);
      // Older app versions saved a checkout key without an in-flight marker.
      // Retain payload-conflict coverage for those existing drafts.
      const restored = JSON.parse(JSON.stringify({...draft,unresolved:undefined}));
      const retry = mount(platform,'wallet',{draft:restored,create});
      const beforeConflict = retry.view();
      const result = await beforeConflict.confirmOrder();
      assert.equal(requests.length,2);
      assert.equal(requests[1].checkoutKey,requests[0].checkoutKey);
      assert.equal(restored.checkoutKey,requests[0].checkoutKey);
      assert.deepEqual(requests[1].payload,{...requests[0].payload,notes:null});
      assert.equal(records.size,1);
      assert.equal(first.state.calls + retry.state.calls,0);
      assert.equal(first.state.opens + retry.state.opens,0);
      assert.ok(!result);
      if (note) {
        assert.equal(conflict?.status,409);
        assert.equal(retry.view().quoted,false);
        assert.equal(retry.view().error,'Your previous order may already exist. Please check My Orders before trying again.');
        assert.equal(restored.orderId,undefined);
        assert.equal(retry.state.reads,0);
        const warning = retry.view().error;
        assert.equal(restored.unresolved,true);
        retry.restart();
        for (const controls of [beforeConflict,retry.view()]) {
          controls.setPromoCode('NEW');
          controls.selectMethod('online');
          await controls.confirmOrder();
          await controls.confirmOrder('cancel');
        }
        const blocked = retry.view();
        assert.equal(blocked.unresolved,true);
        assert.equal(blocked.locked,true);
        assert.equal(blocked.canConfirm,false);
        assert.equal(blocked.paymentMethod,'wallet');
        assert.equal(blocked.promoCode,'');
        assert.equal(blocked.error,warning);
        assert.equal(restored.checkoutKey,requests[0].checkoutKey);
        assert.equal(requests.length,2);
        assert.equal(retry.state.calls,0);
        assert.equal(retry.state.opens,0);
      } else {
        assert.equal(conflict,undefined);
        assert.equal(restored.orderId,orderId);
        assert.equal(retry.view().quoted,true);
        assert.equal(retry.view().unresolved,false);
      }
    });
  }

  test(platform + ' keeps unrelated creation conflicts on the validation path', async () => {
    for (const [status,message] of [
      [409,'Choose a future pickup time.'],
      [409,'Promotion unavailable for this cart.'],
      [400,'Validation failed'],
    ]) {
      const draft = {pickupAt:'2099-01-01T08:00:00Z',paymentMethod:'wallet',checkoutKey:'existing-checkout-001'};
      const {view,state} = mount(platform,'wallet',{
        draft, create() { throw Object.assign(new Error(message),{status}); },
      });
      assert.equal(await view().confirmOrder(),null);
      assert.equal(view().error,'Review your promotion code, pickup time and available items.');
      assert.equal(view().unresolved,false);
      assert.equal(view().canConfirm,true);
      assert.equal(state.creates,1);
      assert.equal(state.calls,0);
      assert.equal(state.opens,0);
    }
  });

  test(platform + ' retains request identity without resubmitting after losing the creation response',async()=>{
    const {state,restart,view} = mount(platform);
    state.lostQuote=true;
    await view().confirmOrder();
    const first = state.key;
    assert.ok(first);
    restart();
    state.lostQuote=false;
    await view().confirmOrder();
    assert.equal(state.key,first);
    assert.equal(state.creates,1);
    assert.equal(view().unresolved,true);
    assert.equal(state.calls,0);
  });
  test(platform + ' resumes by order ID after restart without a second order or charge',async()=>{
    const { state,order,restart,view } = mount(platform,'online');
    await view().confirmOrder();
    order.paymentReference='CM-'+'b'.repeat(32);
    restart();
    assert.equal(view().label,'Check payment status');
    await view().confirmOrder();
    assert.equal(state.reads,1);
    assert.equal(state.creates,1);
    assert.equal(state.calls,0);
    order.paymentStatus='PAID';
    order.paidAt='2026-12-22T12:00:00Z';
    assert.equal((await view().confirmOrder()).id,order.id);
    assert.equal(state.calls,0);
  });
  test(platform + ' enforces discounted Wallet total and requires a tap after top-up', async () => {
    const { state, order, view, funds } = mount(platform);
    order.items[0].unitPrice = 150;
    order.subtotal = 300;
    order.discount = 50;
    funds.balance = 0;
    await view().confirmOrder();
    for (const balance of [null, 0, 249.99]) {
      funds.balance = balance;
      assert.equal(view().canConfirm,false);
      await view().confirmOrder();
    }
    funds.balance = 250;
    assert.equal(view().canConfirm,true);
    assert.equal(view().label,'Pay with Wallet');
    assert.equal(state.calls,0);
    await view().confirmOrder();
    assert.equal(state.calls,1);
    assert.equal(state.opens,0);
  });

  test(platform + ' switches both ways and verifies cancellation before releasing a quote', async () => {
    const { state, order, view } = mount(platform);
    view().selectMethod('online');
    assert.equal(view().paymentMethod,'online');
    view().selectMethod('wallet');
    await view().confirmOrder();
    view().selectMethod('online');
    assert.equal(view().changingTo,'online');
    assert.equal(view().canConfirm,false);
    order.status='cancelled';
    order.paymentStatus='CANCELLED';
    await view().confirmOrder('cancel');
    assert.equal(state.action,'cancel');
    assert.equal(view().paymentMethod,'online');
    assert.equal(view().quoted,false);
    assert.equal(state.creates,1);
    assert.equal(state.opens,0);
  });

  test(platform + ' asks for checkout contact, requires explicit retry and never exposes internal errors', async () => {
    const { state, view } = mount(platform, 'online');
    await view().confirmOrder();
    state.rejection = 'PHONE_REQUIRED';
    await view().confirmOrder();
    assert.equal(view().needsPhone,true);
    assert.match(view().error,/contact number/);
    assert.equal(state.opens,0);
    view().setContactPhone('0770000000');
    assert.equal(state.opens,0);
    state.rejection = null;
    await view().confirmOrder();
    assert.equal(state.contactPhone,'0770000000');
    assert.equal(state.creates,1);
    assert.equal(state.opens,1);
    assert.equal(view().contactPhone,'');
    assert.equal(state.paidItems,0);
  });

  test(platform + ' distinguishes safe checkout errors', async () => {
    const { state, view } = mount(platform, 'online');
    await view().confirmOrder();
    for (const [code,pattern] of [['STOCK_UNAVAILABLE',/ingredient/],['CONTACT_REQUIRED',/email/],
      ['PICKUP_EXPIRED',/pickup/],['PAYMENT_CONFIG',/setup/],['OTHER',/verified/]]) {
      state.rejection = code;
      await view().confirmOrder();
      assert.match(view().error,pattern);
      assert.doesNotMatch(view().error,/private diagnostic/);
    }
    assert.equal(state.opens,0);
  });

  test(platform + ' confirms server quote, blocks duplicate clicks, retries only after verification', async () => {
    const { state, order, view } = mount(platform);
    const first = view();
    await Promise.all([first.confirmOrder(),first.confirmOrder()]);
    assert.equal(state.creates,1);
    assert.ok(state.key.length >= 16);
    assert.equal(state.sentPrice,undefined);
    assert.equal(view().total,250);
    assert.equal(state.calls,0);
    order.paymentStatus='FAILED';
    order.paymentReference='attempt';
    const second = view();
    await Promise.all([second.confirmOrder(),second.confirmOrder()]);
    assert.equal(state.calls,1);
    assert.equal(state.paidItems,0);
    order.paymentStatus='PAID';
    order.paidAt='2030-01-01T07:00:00Z';
    const paid = await view().confirmOrder();
    assert.equal(paid.id,order.id);
    assert.equal(state.previous,'attempt');
    assert.equal(state.paidItems,2);
  });

  test(platform + ' reconciles lost responses without resubmitting or emptying the cart', async () => {
    const {state,view} = mount(platform);
    await view().confirmOrder();
    state.offline=true;
    await view().confirmOrder();
    assert.equal(view().label,'Check payment');
    state.offline=false;
    await view().confirmOrder();
    assert.equal(state.calls,1);
    assert.equal(state.paidItems,0);
  });

  test(platform + ' gateway completion times out pending and customer cancellation retains cart', async () => {
    const {state,order,view} = mount(platform,'online');
    await view().confirmOrder();
    order.paymentReference='attempt';
    await view().confirmOrder();
    assert.equal(state.opens,1);
    assert.equal(state.reads,12);
    assert.equal(view().label,'Check payment');
    order.status='cancelled';
    await view().confirmOrder('cancel');
    assert.equal(state.action,'cancel');
    assert.equal(state.paidItems,0);
    assert.equal(view().canConfirm,false);
  });
}
