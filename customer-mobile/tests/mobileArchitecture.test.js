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
  await assert.rejects(wallet.getWalletBalance(), /log in to view your wallet/);
  await assert.rejects(request.paymentRequest('/wallet/topups'), /log in before making a payment/);
  token = 'fixture';
  await assert.rejects(wallet.getWalletBalance(), /Already pending/);
});

test('wallet top-up sends amount once and trusts only the verified balance', async () => {
  const calls = [];
  const service = load('services/paymentService.js', {
    '../features/payments/paymentRequest': { async paymentRequest(url, options) {
      calls.push([url, options]);
      return options ? { orderId: 'fixture' } : { status: 'paid', newBalance: 420 };
    } },
    '../features/payments/payHereSdk': { openPayHere: async () => ({ type: 'completed' }) },
  });
  assert.deepEqual(await service.startPayment({ amount: 100 }), { status: 'success', orderId: 'fixture', newBalance: 420 });
  assert.deepEqual(calls, [['/wallet/topups', { method: 'POST', data: { amount: 100 } }], ['/wallet/topups/fixture', undefined]]);
});

test('PayHere SDK maps fields and booking distinguishes dismissal, failure and server confirmation', async () => {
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
    '../features/payments/payHereSdk': sdk,
    '../features/booking/bookingPaymentApi': bookingApi({
      post: async url => {
        assert.equal(url, '/bookings/a%2Fb/payhere');
        return { data: { data: { orderId: 'fixture', merchantId: 'test' } } };
      },
      async get(url, options) {
        reads++;
        if (options) {
          assert.equal(url, '/bookings/a%2Fb/payhere-status');
          assert.equal(options.params.orderId, 'fixture');
          return { data: { data: { status: 'SUCCESS' } } };
        }
        return { data: { data: { payment_status: 'COMPLETED' } } };
      },
    }),
  });
  outcome = 0;
  assert.equal((await startBookingPayHerePayment('a/b')).status, 'cancelled');
  outcome = 1;
  assert.equal((await startBookingPayHerePayment('a/b')).status, 'failed');
  assert.equal(reads, 0);
  outcome = 2;
  assert.equal((await startBookingPayHerePayment('a/b')).booking.payment_status, 'COMPLETED');
  assert.equal(reads, 2);
});

function paymentHarness(api, pay, { method = 'PAYHERE', orderId, effects = [], appState } = {}) {
  const calls = [];
  const holds = holdStore();
  const bookingHold = holds.setActiveBookingHold({ id: 'hold', hold_expires_at: '2099-01-01', payHereOrderId: orderId });
  const hook = load('features/booking/useBookingPayment.js', {
    react: {
      useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
      useCallback: fn => fn, useRef: current => ({ current }), useEffect: fn => effects.push(fn),
    },
    'react-native': { AppState: appState }, '@react-navigation/native': { useFocusEffect() {} },
    '../../viewmodels/usePaymentViewModel': () => ({
      booking: { selectedDate: '2026-01-01', selectedTime: '10:00' }, paymentMethod: method, totalPrice: 0,
    }),
    '../../services/bookingPayhereService': { startBookingPayHerePayment: pay },
    '../../services/bookingHoldService': holds,
    './bookingPaymentApi': bookingApi(api),
    '../../services/walletService': { getWalletBalance: async () => 100 },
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
  const booking = { payment_status: 'COMPLETED', id: 'hold' };
  const confirmed = paymentHarness({}, async () => ({ status: 'success', booking }));
  await confirmed.vm.handleConfirmPayment();
  assert.equal(confirmed.calls[0][0], 'MainTabs');
  assert.equal(confirmed.calls[0][1].screen, 'BookingConfirmation');
  assert.equal(confirmed.calls[0][1].params.booking, booking);
  assert.equal(confirmed.holds.getActiveBookingHold(), null);
});

test('wallet defers to pending PayHere and requires a completed server payment', async () => {
  const posts = [];
  const api = {
    get: async () => ({ data: { data: { status: 'PENDING' } } }),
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
