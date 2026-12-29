// Mocked UI logic only. Execute both real checkout hooks with isolated hook cells and API doubles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function mount(platform, method = 'wallet') {
  const file = platform === 'web'
    ? '../src/customer/features/cafe-storefront/viewmodels/useCafeReviewPaymentViewModel.js'
    : '../../customer-mobile/src/viewmodels/useCafeReviewPaymentViewModel.js';
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    .replace(/^import .*;$/gm,'').replace('export default function', 'function');
  const cells = [];
  let cursor = 0;
  const draft = { pickupAt:'2030-01-01T08:00:00Z', paymentMethod:method };
  const lines = [{ menuItemId:'tea', quantity:2, unitPrice:10 }];
  const state = { calls:0, paidItems:0, reads:0, creates:0, opens:0 };
  const order = { ...draft, id:'order', total:250, items:lines, status:'pending',
    paymentReference:null, paymentStatus:'PENDING' };
  const funds = { balance: 500, isLoading:false, loadWallet(){}, refreshActivity(){} };
  const api = {
    async createCustomerOrder(input) {
      state.creates++;
      order.paymentMethod = input.paymentMethod;
      state.key = input.checkoutKey;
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
    api, draft, funds,
    useState(initial) {
      const i = cursor++;
      if (!(i in cells)) cells[i] = typeof initial === 'function' ? initial() : initial;
      return [cells[i], value => { cells[i] = value; }];
    },
    useRef(initial) { const i = cursor++; return cells[i] ??= {current:initial}; },
    cafeCartStore: { draft:()=>draft, remember:data=>Object.assign(draft,data), save:async data=>Object.assign(draft,data), clear(){state.paidItems=2;}, getSnapshot:()=>lines, changeQuantity:(_,qty)=>{state.paidItems -= qty;} },
    cafeCheckoutStore: { get:()=>draft, clear(){} },
    calculateCartTotal:()=>20, countCartItems:()=>2,
    setTimeout:fn=>fn(), window:{open:()=>({close(){}})},
    require:()=>({NativeModules:{PayhereOfficial:true}}),
    openCheckout:()=>state.opens++, openPayHere:async()=>state.opens++,
  };
  const render = vm.runInNewContext(source + '\n() => useCafeReviewPaymentViewModel(' + (platform === 'web' ? 'funds' : 'draft, funds') + ')', context);
  return { state, order, funds, restart:()=>{cells.length=0;}, view:()=>{cursor=0;return render();} };
}

for (const platform of ['web','mobile']) {
  test(platform + ' reuses request identity after losing the creation response',async()=>{
    const {state,restart,view} = mount(platform);
    state.lostQuote=true;
    await view().confirmOrder();
    const first = state.key;
    assert.ok(first);
    restart();
    state.lostQuote=false;
    await view().confirmOrder();
    assert.equal(state.key,first);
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
