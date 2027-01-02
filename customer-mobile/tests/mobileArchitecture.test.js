const assert = require('node:assert/strict');
const test = require('node:test');
const { load } = require('./helpers/groupBookingApiRender');

function bookingApi(api) {
  return load('features/booking/bookingPaymentApi.js', { '../../services/api/apiClient': api });
}

function holdStore(api = {}) {
  return load('services/bookingHoldService.js', { './api/apiClient': api });
}

test('the held price and server clock survive a return to the payment screen', async () => {
  const now = Date.now();
  const booking = { id: 'hold', total_amount: '1250.50', status: 'PENDING', payment_status: 'PENDING',
    server_now: new Date(now + 60000).toISOString(), hold_expires_at: new Date(now + 360000).toISOString() };
  const response = { data: { data: { booking } } };
  const holds = holdStore({ post: async () => response, get: async () => ({ data: { data: booking } }) });
  const held = await holds.createBookingHold({ totalPrice: 2000, selectedPodId: 'pod' });
  assert.equal(held.bookingParams.totalPrice, 1250.50);
  assert.equal(holds.getBookingHoldRemainingSeconds(held), 300);
  assert.equal((await holds.validateActiveBookingHold()).booking.bookingParams.totalPrice, 1250.50);
});

test('root booking routes reach nested tabs with unchanged params, tab callers navigate directly', () => {
  const { navigateBookingTab } = load('navigation/bookingRoutes.js', {});
  const calls = [];
  const navigation = { navigate: (...args) => calls.push(args), getState: () => ({ routeNames: ['MainTabs'] }) };
  const params = { selectedPodId: 'p', selectedTime: '10:00' };
  navigateBookingTab(navigation, 'Bookings', params);
  assert.deepEqual(calls.pop(), ['MainTabs', { screen: 'Bookings', params }]);
  navigation.getState = () => ({ routeNames: ['Bookings'] });
  navigateBookingTab(navigation, 'Bookings', params);
  assert.deepEqual(calls.pop(), ['Bookings', params]);
});

test('logout clears active and expired holds and rejects a late create response', async () => {
  const holds = holdStore({ post: async () => ({ data: { data: { booking: { id: 'late', hold_expires_at: '2099-01-01' } } } }) });
  const creating = holds.createBookingHold({});
  holds.setActiveBookingHold({ id: 'old', hold_expires_at: '2099-01-01' });
  holds.resetBookingHolds();
  assert.equal(holds.getActiveBookingHold(), null);
  await assert.rejects(creating, /session ended/);
  holds.setActiveBookingHold({ id: 'expired', hold_expires_at: '2000-01-01' });
  assert.equal(holds.getActiveBookingHold(), null);
  holds.resetBookingHolds();
  assert.equal(holds.consumeExpiredBookingHold(), null);
});

test('Home hydrates a pending hold, selects the earliest paid future booking and clears cancellation', () => {
  const holds = holdStore();
  const { reconcileHomeBookings } = load('features/booking/reconcileHomeBookings.js', {
    '../../services/bookingHoldService': holds,
  });
  const pending = { id: 'held', status: 'PENDING', payment_status: 'PENDING', server_now: '2026-01-01',
    hold_expires_at: '2026-01-01T00:05Z', start_time: '2026-01-02', end_time: '2026-01-02T01:00Z' };
  const paid = { id: 'paid', status: 'CONFIRMED', payment_status: 'COMPLETED', start_time: '2026-01-03' };
  const now = new Date('2026-01-01');
  assert.equal(reconcileHomeBookings([pending, { ...paid, start_time: '2026-01-04' },
    { ...paid, start_time: '2025-12-31' }, paid], now), paid);
  assert.equal(holds.getActiveBookingHold().id, 'held');
  assert.equal(reconcileHomeBookings([{ ...pending, status: 'CANCELLED' }], now), null);
  assert.equal(holds.getActiveBookingHold(), null);
});

test('Home ignores a booking response arriving after unmount', async () => {
  const effects = [];
  const reconciled = [];
  const home = load('viewmodels/useHomeViewModel.js', {
    react: { useRef: current => ({ current }), useState: value => [value, () => {}], useEffect: fn => effects.push(fn) },
    '../services/api/apiClient': { get: async () => ({ data: { success: true, data: { bookings: [] } } }) },
    '../features/booking/reconcileHomeBookings': { reconcileHomeBookings: rows => reconciled.push(rows) },
  }).default;
  home();
  const cleanup = effects.map(effect => effect());
  cleanup.forEach(dispose => dispose?.());
  await new Promise(setImmediate);
  assert.deepEqual(reconciled, []);
});

test('wallet and payment requests require a session and preserve server error messages', async () => {
  let intercept;
  let token;
  const client = load('services/api/apiClient.js', {
    '../../config/api': { API_BASE_URL: 'https://fixture.invalid/api' },
    '../authSessionService': { getStoredAuthToken: async () => token },
    axios: { create: () => ({
      interceptors: { request: { use: fn => { intercept = fn; } } },
      async request(config) {
        await intercept(config);
        assert.equal(config.headers.Authorization, 'Bearer fixture');
        throw { response: { status: 409, data: { message: 'Already pending' } } };
      },
    }) },
  });
  const request = load('features/payments/paymentRequest.js', { '../../services/api/apiClient': client });
  const wallet = load('services/walletService.js', { '../features/payments/paymentRequest': request });
  await assert.rejects(wallet.getWalletBalance(), /sign in to view your wallet/);
  await assert.rejects(request.paymentRequest('/wallet/topups'), /sign in before making a payment/);
  token = 'fixture';
  await assert.rejects(wallet.getWalletBalance(), /Already pending/);
});

test('Wallet retries and SDK dismissal use one durable request and server evidence', async () => {
  const stored = new Map([['user',JSON.stringify({ id: 'user-a' })]]);
  const requestKey = require('node:crypto').randomUUID();
  const orderId = 'WT-261228-ABCDEF';
  let posts = 0, opens = 0, state = 'paid';
  const harness = () => load('features/payments/walletAttempt.js', {
    'react-native': { NativeModules:{ PayhereOfficial:{} } },
    '../../config/api': { USER_KEY:'user' },
    '@react-native-async-storage/async-storage': {
      getItem:key=>stored.get(key) ?? null, setItem:(key,val)=>stored.set(key,val), removeItem:key=>stored.delete(key),
    },
    './paymentRequest': { async paymentRequest(url, options) {
      if (url === '/wallet') return {requestKey};
      if (options) {
        posts++;
        assert.equal(url,'/wallet/topups');
        assert.deepEqual(options.data,{amount:100,requestKey});
        return {orderId,amount:'100.00',currency:'LKR'};
      }
      assert.equal(url,'/wallet/topups/'+orderId);
      if (state === 'offline') throw new Error();
      return {orderId, creditConfirmed:state==='paid',verification:'credited',transactionId:'ledger',amount:100,status:state,newBalance:state === 'paid' ? 420 : null};
    } },
    './payHereSdk': { openPayHere: async () => {opens++; return { type:'dismissed' };} },
  });
  const service = load('services/paymentService.js', { '../features/payments/walletAttempt':harness(),
    '../features/payments/paymentRequest':{}, '../features/payments/payHereSdk':{} });
  const [first,second] = await Promise.all([1,2].map(()=>service.startPayment({amount:100})));
  assert.equal(first.status,'success');
  assert.equal(second.newBalance,420);
  assert.equal(posts,1);
  state='offline';
  assert.equal((await service.startPayment({amount:100})).status,'pending');
  state='pending';
  assert.equal((await harness().walletAttempt()).status,'pending');
  state='cancelled';
  assert.equal((await harness().walletAttempt()).status,'cancelled');
  assert.equal(await harness().walletAttempt(),null);
  assert.equal(posts,2);
  assert.equal(opens,2);
});

test('Booking reconciles SDK dismissal and errors against the server before deciding settlement', async () => {
  let outcome;
  let reads = 0;
  const sdk = load('features/payments/payHereSdk.js', {
    'react-native': { NativeModules: { PayhereOfficial: { startPayment() {} } } },
    '@payhere/payhere-mobilesdk-reactnative': { default: {
      startPayment(order, success, failure, dismiss) {
        assert.equal(order.order_id, 'fixture');
        assert.equal(order.merchant_id, 'test');
        [dismiss, failure, success][outcome]('fixture');
      },
    } },
  });
  const { startBookingPayHerePayment } = load('services/bookingPayhereService.js', {
    'react-native': { NativeModules: { PayhereOfficial: {} } },
    '../features/payments/payHereSdk': sdk,
    '../features/booking/bookingPaymentApi': bookingApi({
      post: async url => {
        assert.equal(url, '/bookings/a%2Fb/payhere');
        return { data: { data: { orderId: 'fixture', merchantId: 'test', bookingId: 'a/b', amount:'100.00', currency:'LKR' } } };
      },
      async get(url, options) {
        reads++;
        if (options) {
          assert.equal(url, '/bookings/a%2Fb/payhere-status');
          assert.equal(options.params.orderId, 'fixture');
          return { data: { data: { bookingId:'a/b', orderId:'fixture', status: outcome === 1 ? 'FAILED' : 'SUCCESS' } } };
        }
        return { data: { data: { id:'a/b', payment_status: 'COMPLETED' } } };
      },
    }),
  });
  outcome = 0;
  assert.equal((await startBookingPayHerePayment('a/b')).status, 'success');
  outcome = 1;
  assert.equal((await startBookingPayHerePayment('a/b')).status, 'failed');
  assert.equal(reads, 3);
  outcome = 2;
  assert.equal((await startBookingPayHerePayment('a/b')).booking.payment_status, 'COMPLETED');
  assert.equal(reads, 5);
});

const holdRead = async () => ({data:{data:{
  id:'hold', is_organizer:true, booking_type:'SOLO', total_amount:100, status:'PENDING',
  payment_status:'PENDING', hold_expires_at:'2099-01-01', server_now:'2026-01-01',
}}});

function paymentHarness(api, pay, { method = 'PAYHERE', orderId, effects = [], appState, inactive = false } = {}) {
  const calls = [];
  const holds = holdStore();
  const bookingHold = holds.setActiveBookingHold({ id: 'hold', hold_expires_at: '2099-01-01', payHereOrderId: orderId });
  let states = 0;
  const hook = load('features/booking/useBookingPayment.js', {
    react: {
      useState: initial => {
        const value = typeof initial === 'function' ? initial() : initial;
        states++;
        return [states === 8 ? 100 : states === 9 ? false : value, () => {}];
      },
      useCallback: fn => fn, useRef: current => ({ current }), useEffect: fn => effects.push(fn),
    },
    'react-native': { AppState: appState }, '@react-navigation/native': { useFocusEffect() {} },
    '../../viewmodels/usePaymentViewModel': () => ({
      booking: { selectedDate: '2026-01-01', selectedTime: '10:00' }, paymentMethod: method, totalPrice: 100,
    }),
    '../../services/bookingPayhereService': { startBookingPayHerePayment: pay },
    '../../services/bookingHoldService': holds,
    './bookingPaymentApi': bookingApi({ get: holdRead, ...api }),
    '../../services/walletService': { getWalletBalance: async onStatus => { onStatus?.(inactive); return 100; } },
  }).default;
  const navigation = { goBack: () => calls.push('back'), navigate: (...args) => calls.push(args) };
  return { holds, calls, vm: hook({ navigation, route: { params: { bookingHold } } }) };
}

test('cancellation submits once, clears hold and returns only on success', async () => {
  const posts = [];
  const app = paymentHarness({ post: async url => posts.push(url) });
  await Promise.all([app.vm.cancelBooking(), app.vm.cancelBooking()]);
  assert.deepEqual(posts, ['/bookings/hold/cancel']);
  assert.equal(app.holds.getActiveBookingHold(), null);
  assert.deepEqual(app.calls, ['back']);
  const expired = paymentHarness({ post: async () => { throw { response: { status: 410 } }; } });
  await expired.vm.cancelBooking();
  assert.deepEqual(expired.calls, []);
  assert.equal(expired.holds.consumeExpiredBookingHold().id, 'hold');
});

test('pending payment cannot navigate to confirmation and duplicate taps submit once', async () => {
  let count = 0;
  const app = paymentHarness({}, async () => { count++; return { status: 'pending' }; });
  await Promise.all([app.vm.handleConfirmPayment(), app.vm.handleConfirmPayment()]);
  assert.equal(count, 1);
  assert.deepEqual(app.calls, []);
  assert.equal(app.holds.getActiveBookingHold().id, 'hold');
  const booking = { status:'CONFIRMED', payment_status: 'COMPLETED', id: 'hold' };
  const confirmed = paymentHarness({}, async () => ({ status: 'success', booking }));
  await confirmed.vm.handleConfirmPayment();
  assert.equal(confirmed.calls[0][0], 'MainTabs');
  assert.equal(confirmed.calls[0][1].screen, 'BookingConfirmation');
  assert.equal(confirmed.calls[0][1].params.booking, booking);
  assert.equal(confirmed.holds.getActiveBookingHold(), null);
});

test('stale Wallet is rechecked before debit while direct card checkout stays independent', async () => {
  let debits = 0, cards = 0;
  const api = { post: async () => { debits++; } };
  const card = async () => { cards++; return { status: 'failed' }; };
  await paymentHarness(api, card, { method: 'WALLET', inactive: true }).vm.handleConfirmPayment();
  assert.equal(debits, 0);
  assert.equal(cards, 0);
  await paymentHarness(api, card, { inactive: true }).vm.handleConfirmPayment();
  assert.equal(cards, 1);
  assert.equal(debits, 0);
});

test('wallet defers to pending PayHere and requires a completed server payment', async () => {
  const posts = [];
  const api = {
    get: holdRead,
    post: async path => {
      posts.push(path);
      return { data: { data: { status: 'PENDING' } } };
    },
  };
  const pending = paymentHarness(api, undefined, { method: 'WALLET', orderId: 'prior' });
  await pending.vm.handleConfirmPayment();
  assert.deepEqual(posts, []);
  const wallet = paymentHarness(api, undefined, { method: 'WALLET' });
  await wallet.vm.handleConfirmPayment();
  assert.deepEqual(posts, ['/bookings/hold/pay-wallet']);
  assert.deepEqual(wallet.calls, []);
  assert.equal(wallet.holds.getActiveBookingHold().id, 'hold');
});

test('lost Wallet response recovers the same confirmed Booking with one debit request', async () => {
  let requests = 0;
  const api = {
    get: async () => requests === 0 ? holdRead() : { data: { data: {
      id: 'hold', status: 'CONFIRMED', payment_status: 'COMPLETED', payment_method: 'WALLET',
    } } },
    post: async () => { requests++; throw new Error('Response lost'); },
  };
  const app = paymentHarness(api, undefined, { method: 'WALLET' });
  await app.vm.handleConfirmPayment();
  assert.equal(requests, 1);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0][1].screen, 'BookingConfirmation');
  assert.equal(app.holds.getActiveBookingHold(), null);
});

test('expired and foreign sessions cannot submit payment or display an old Booking confirmation', async () => {
  for (const status of [401, 403, 404]) {
    const app = paymentHarness({
      get: async () => { throw { response: { status } }; },
      post: async () => assert.fail('Unexpected payment'),
    }, undefined, { method: 'WALLET' });
    await app.vm.handleConfirmPayment();
    assert.deepEqual(app.calls, []);
  }
});

test('payment unmount removes the countdown, foreground subscription and ignores late checkout', async t => {
  const effects = [];
  let removed = false;
  const appState = { addEventListener(event) {
    assert.equal(event, 'change');
    return { remove() { removed = true; } };
  } };
  const timer = t.mock.method(global, 'setInterval', () => 'countdown');
  const clear = t.mock.method(global, 'clearInterval', () => {});
  let finish;
  const app = paymentHarness({}, async (id, ready) => new Promise(resolve => {
    finish = () => {
      ready({ orderId: 'late' });
      resolve({ status: 'success', booking: { id, payment_status: 'COMPLETED' } });
    };
  }), { effects, appState });
  const cleanup = effects.map(effect => effect());
  assert.equal(timer.mock.calls[0].arguments[1], 1000);
  const paying = app.vm.handleConfirmPayment();
  await new Promise(resolve => setImmediate(resolve));
  cleanup.forEach(dispose => dispose?.());
  app.holds.resetBookingHolds();
  finish();
  await paying;
  assert.equal(removed, true);
  assert.equal(clear.mock.calls[0].arguments[0], 'countdown');
  assert.deepEqual(app.calls, []);
  assert.equal(app.holds.getActiveBookingHold(), null);
});

test('real Axios adapter receives normalized URL, JSON payload and stored session without a network request', async () => {
  const axios = require('axios');
  let reads = 0;
  const client = load('services/api/apiClient.js', {
    axios,
    '../../config/api': { API_BASE_URL: 'https://fixture.invalid/api' },
    '../authSessionService': { getStoredAuthToken: async () => { reads++; return 'fixture'; } },
  });
  const seen = [];
  client.default.defaults.adapter = async config => {
    seen.push([axios.getUri(config), config.method, config.headers.Authorization, config.data]);
    return { status: 200, config, data: { success: true, data: { orderId: 'fixture' } } };
  };
  const { paymentRequest } = load('features/payments/paymentRequest.js', { '../../services/api/apiClient': client });
  const result = await paymentRequest('/wallet/topups', { method: 'POST', data: { amount: 125 } });
  assert.deepEqual(result, { orderId: 'fixture' });
  assert.equal(reads, 1);
  assert.deepEqual(seen, [['https://fixture.invalid/api/wallet/topups', 'post', 'Bearer fixture', '{"amount":125}']]);
});
