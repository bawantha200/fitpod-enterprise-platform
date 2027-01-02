const assert = require('node:assert/strict');
const test = require('node:test');
const { createElement, Fragment } = require('react');
const { find, load, renderScreen, words } = require('./helpers/groupBookingApiRender');

const serverNow = '2026-12-06T08:00:00.000Z';
const preview = {
  deadline: '2026-12-06T08:01:02.000Z', server_now: serverNow,
  expected_refund: { amount: '72.63', currency: 'LKR', destination: 'FITPOD_WALLET' },
  refund_processing: 'WALLET_CREDIT_ON_CONFIRM',
};
const button = (tree, label) => find(tree, (node) => node.type === 'TouchableOpacity' && words(node).trim() === label);
const componentFile = 'views/components/PaidBookingCancellation.js';

function renderCancellation(t, overrides = {}) {
  let now = 10_000;
  let index = 0;
  let effect;
  const values = [];
  const react = {
    createElement, Fragment,
    useState(initial) {
      const slot = index++;
      if (!(slot in values)) values[slot] = initial;
      return [values[slot], (value) => { values[slot] = value; }];
    },
    useRef(initial) {
      const slot = index++;
      return values[slot] ??= { current: initial };
    },
    useEffect(run, deps) {
      if (effect?.deps.every((value, slot) => value === deps[slot])) return;
      effect?.cleanup?.();
      effect = { deps, run };
    },
  };
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { default: Component } = load(componentFile, {
    react, 'react-native': new Proxy({}, { get: (_, name) => name }), './AppText': 'Text',
  });
  const props = {
    preview, requestStartedAt: now, refreshing: false, focused: true, bookingType: 'Group',
    bookingDate: 'Sunday 6 December', sessionTime: '1:31 PM – 2:31 PM', totalAmount: '100.01',
    onRefresh: t.mock.fn(async () => {}), onCancel: t.mock.fn(async () => {}), ...overrides,
  };
  return {
    props,
    render() {
      index = 0;
      const tree = Component(props);
      if (effect?.run) {
        effect.cleanup = effect.run();
        effect.run = null;
      }
      return tree;
    },
    advance(ms) {
      now += ms;
      t.mock.timers.tick(ms);
    },
  };
}

test('shows the wallet refund destination and counts down across focus changes', (t) => {
  const ui = renderCancellation(t);
  let tree = ui.render();
  assert.match(words(tree), /Cancellation available for00:01:02/);
  button(tree, 'Cancel Booking').props.onPress();
  tree = ui.render();
  assert.match(words(tree), /Cancel Booking\?.*Group Booking.*Sunday 6 December.*1:31 PM.*Booking total · LKR 100.01/);
  assert.match(words(tree), /Expected refund · LKR 72.63.*Refund destination · FitPod Wallet/);
  assert.match(words(tree), /Each payer receives their eligible contribution through their original payment method/);
  assert.match(words(tree), /Your eligible payment is credited to your FitPod Wallet/);
  assert.ok(button(tree, 'Keep Booking'));
  ui.props.focused = false;
  tree = ui.render();
  assert.equal(find(tree, (node) => node.type === 'Modal').props.visible, false);
  ui.advance(60_001);
  ui.props.focused = true;
  tree = ui.render();
  assert.match(words(tree), /00:00:02/);
  ui.advance(1999);
  tree = ui.render();
  assert.equal(button(tree, 'Cancel Booking'), undefined);
  assert.equal(button(tree, 'Confirm Cancellation').props.disabled, true);
  assert.equal(ui.props.onRefresh.mock.callCount(), 1);
  assert.equal(ui.props.onCancel.mock.callCount(), 0);
  ui.props.preview = null;
  assert.equal(button(ui.render(), 'Confirm Cancellation').props.disabled, true);
});

test('shows the original payment method for a card cancellation preview', (t) => {
  const ui = renderCancellation(t);
  ui.props.preview = { ...ui.props.preview, refund_processing: 'CARD_REFUND_ON_CONFIRM',
    expected_refund: { ...ui.props.preview.expected_refund, destination: 'ORIGINAL_PAYMENT_METHOD' } };
  button(ui.render(), 'Cancel Booking').props.onPress();
  const copy = words(ui.render());
  assert.match(copy, /Refund destination · Original payment method/);
  assert.match(copy, /Processing times may vary depending on PayHere and your bank/);
  assert.doesNotMatch(copy, /credited to your FitPod Wallet/);
});

test('blocks duplicate confirms immediately and closes the modal after cancellation', async (t) => {
  let complete;
  const pending = new Promise((resolve) => { complete = resolve; });
  const onCancel = t.mock.fn(() => pending);
  const ui = renderCancellation(t, { bookingType: 'Individual', onCancel });
  button(ui.render(), 'Cancel Booking').props.onPress();
  const confirm = button(ui.render(), 'Confirm Cancellation').props.onPress;
  const first = confirm();
  await confirm();
  assert.equal(onCancel.mock.callCount(), 1);
  assert.equal(button(ui.render(), 'Keep Booking').props.disabled, true);
  ui.props.preview = null;
  complete();
  await first;
  assert.equal(find(ui.render(), (node) => node.type === 'Modal'), undefined);
});

test('the action needs a server preview and can never submit after the absolute deadline', async (t) => {
  const ui = renderCancellation(t, { preview: null });
  assert.equal(button(ui.render(), 'Cancel Booking'), undefined);
  ui.props.preview = preview;
  button(ui.render(), 'Cancel Booking').props.onPress();
  const confirm = button(ui.render(), 'Confirm Cancellation').props.onPress;
  ui.advance(62_001);
  await confirm();
  assert.equal(ui.props.onCancel.mock.callCount(), 0);
  assert.equal(button(ui.render(), 'Confirm Cancellation').props.disabled, true);
});

test('Booking Details refreshes after POST and displays the credited refund receipt', async () => {
  const id = 'booking-with-paid-cancellation';
  let status = 'CONFIRMED';
  let detailRequests = 0;
  const client = {
    async get(path) {
      assert.equal(path, `/bookings/${id}`);
      detailRequests += 1;
      const cancelled = status === 'CANCELLED';
      return { data: { data: {
        id, status, booking_type: 'SOLO', is_organizer: true, payment_status: 'COMPLETED',
        start_time: preview.deadline, end_time: '2026-12-06T10:00:00.000Z', server_now: serverNow,
        total_amount: '72.63', access_passcode: cancelled ? null : '123456',
        access_passcode_status: cancelled ? 'REVOKED' : 'ACTIVE',
        paid_cancellation: cancelled ? null : preview,
        paid_refund: cancelled ? {
          id: 'refund-receipt-1', amount: '72.63', currency: 'LKR',
          destination: 'FITPOD_WALLET', credited_at: serverNow,
        } : null,
        cancelled_at: cancelled ? serverNow : null,
      } } };
    },
    async post(path) {
      assert.equal(path, `/bookings/${id}/cancel-paid`);
      status = 'CANCELLED';
      return { data: { data: {
        booking_id: id, status, payment_status: 'COMPLETED', cancelled_at: serverNow,
        refund_processing: 'CREDITED',
        refund: { id: 'refund-receipt-1', amount: '72.63', currency: 'LKR', destination: 'FITPOD_WALLET', credited_at: serverNow },
      } } };
    },
  };
  const screen = await renderScreen('BookingDetailsScreen', client, { params: { bookingId: id } });
  const initial = words(screen.tree);
  assert.ok(initial.indexOf('Payment Information') < initial.indexOf('Cancellation available for'));
  const cancellation = find(screen.tree, (node) => node.type?.name === 'PaidBookingCancellation');
  await cancellation.props.onCancel();
  assert.equal(detailRequests, 2);
  const cancelled = screen.render();
  assert.match(words(cancelled), /Booking statusCANCELLED.*Cancelled at.*Payment statusPaid/);
  assert.match(words(cancelled), /Refund completed.*Credited to FitPod Wallet.*Refund amountLKR 72.63.*Refund destinationFitPod Wallet.*Refund referencerefund-receipt-1/);
  assert.doesNotMatch(words(cancelled), /Cancel Booking/);
  assert.equal(find(cancelled, (node) => node.type?.name === 'AccessPassCard').props.canRevealPasscode, false);
});

test('Booking Details refreshes the server preview on foreground and hides Group participant controls', async () => {
  const id = 'group-paid-cancellation';
  let detailRequests = 0;
  let isOrganizer = true;
  let nextPreview = preview;
  const client = {
    async get(path) {
      if (path === `/group-bookings/${id}`) {
        return { data: { data: { status: 'CONFIRMED', viewer: {}, participants: [] } } };
      }
      assert.equal(path, `/bookings/${id}`);
      detailRequests += 1;
      return { data: { data: {
        id, status: 'CONFIRMED', booking_type: 'SHARED', is_organizer: isOrganizer, payment_status: 'COMPLETED',
        start_time: preview.deadline, end_time: '2026-12-06T10:00:00.000Z', total_amount: '100.01',
        server_now: serverNow, paid_cancellation: nextPreview,
      } } };
    },
  };
  const screen = await renderScreen('BookingDetailsScreen', client, { params: { bookingId: id } });
  assert.ok(button(screen.tree, 'Cancel Booking'));
  screen.emitAppState('background');
  assert.equal(button(screen.render(), 'Cancel Booking'), undefined);
  nextPreview = null;
  screen.emitAppState('active');
  await new Promise(setImmediate);
  assert.equal(detailRequests, 2);
  assert.equal(button(screen.render(), 'Cancel Booking'), undefined);
  isOrganizer = false;
  nextPreview = preview;
  const participant = await renderScreen('BookingDetailsScreen', client, { params: { bookingId: id } });
  assert.equal(button(participant.tree, 'Cancel Booking'), undefined);
});
