const assert = require('node:assert/strict');
const test = require('node:test');
const { createElement, Fragment } = require('react');
const { load: loadComponent } = require('./helpers/groupBookingApiRender');

const hosts = new Proxy({}, { get: (_, name) => name });
const tick = () => new Promise(setImmediate);
const time = '2026-12-05T10:00:00.000Z';
const FRIENDS = [{ id: 'profile-a', name: 'Nimali' }, { id: 'profile-b', name: 'Arun' }, { id: 'profile-c', name: 'Chamara' }];

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
  if (!node || typeof node !== 'object') return undefined;
  if (predicate(node)) return node;
  return find(node.props?.children, predicate);
}

function words(node) {
  if (Array.isArray(node)) return node.map(words).join('');
  return node && typeof node === 'object' ? words(node.props?.children) : String(node || '');
}

function setup({ capacity = 3, friends = FRIENDS, unavailable = [], enabled = true, failCapabilities = false } = {}) {
  let cursor = 0;
  let focusCursor = 0;
  let failFriends = false;
  let failEligibility = false;
  const eligibilityRequests = [];
  const state = [];
  const effects = [];
  const requests = [];
  const destinations = [];
  const react = {
    createElement,
    useState(initial) {
      const key = cursor++;
      if (!(key in state)) state[key] = typeof initial === 'function' ? initial() : initial;
      return [state[key], (value) => { state[key] = typeof value === 'function' ? value(state[key]) : value; }];
    },
    useRef(initial) { const key = cursor++; return state[key] ??= { current: initial }; },
    useCallback(callback, deps) { callback.testDependencies = deps; return callback; },
  };
  const navigationHooks = {
    useFocusEffect(callback) {
      const key = focusCursor++;
      const deps = callback.testDependencies;
      const previous = effects[key];
      if (previous && deps.every((value, index) => value === previous.deps[index])) return;
      previous?.cleanup?.();
      effects[key] = { deps, cleanup: callback() };
    },
  };
  const apiClient = {
    async get(url) {
      if (url.endsWith('/friends') && failFriends) throw new Error('Offline');
      if (url.endsWith('/capabilities') && failCapabilities) throw new Error('Offline');
      const data = url.endsWith('/capabilities') ? { twoRounds: enabled } : url.endsWith('/friends') ? friends : url === '/pods'
        ? [{ id: 'pod-a', name: 'FitPod', isAvailable: true, capacity }]
        : { slots: [{ startTime: time, endTime: '2026-12-05T11:00:00.000Z', price: 100 }] };
      return { data: { data } };
    },
    async post(url, body) {
      if (url.endsWith('/eligibility')) {
        eligibilityRequests.push(body);
        if (failEligibility) throw { response: { data: { message: 'Wallet eligibility preview is not available yet.' } } };
        const count = body.selectedFriendIds.length + 1;
        return { data: { data: {
          friends: friends.map(({ id, name }) => ({ id, name, available: !unavailable.includes(id) })),
          totalCents: 10000, participantCount: count, organizerShareCents: Math.ceil(10000 / count),
          requestKey: 'quote-key', organizerAvailable: true,
        } } };
      }
      requests.push({ url, body });
      return { data: { data: { booking: { id: 'group-a' } } } };
    },
  };
  const service = loadComponent('services/groupBookingService.js', { './api/apiClient': apiClient });
  const viewModel = loadComponent('viewmodels/useGroupInvitationViewModel.js', {
    react, '@react-navigation/native': navigationHooks, '../services/groupBookingService': service,
  });
  const native = { ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Image', 'StatusBar', 'TextInput', 'TouchableOpacity', 'View'].map((name) => [name, name])), BackHandler: { addEventListener: () => ({ remove() {} }) } };
  const ui = loadComponent('views/components/GroupInvitationUI.js', {
    react, 'react-native': native, 'react-native-safe-area-context': hosts,
    'lucide-react-native': hosts, '@react-navigation/native': navigationHooks, './BookingHeader': 'BookingHeader', './AppText': 'AppText',
  });
  const { default: Screen } = loadComponent('views/screens/GroupInvitationScreen.js', {
    react, 'react-native': native, 'lucide-react-native': hosts, '@react-navigation/native': navigationHooks,
    '../components/AppText': 'AppText', '../components/GroupInvitationUI': ui,
    '../../viewmodels/useGroupInvitationViewModel': viewModel,
  });
  const navigation = { navigate: (...args) => destinations.push(args) };
  const route = { params: { selectedPodId: 'pod-a', selectedDateKey: '2026-12-05', durationId: 'duration-a', startTime: time, returnTo: 'Bookings' } };
  function render() {
    cursor = 0;
    focusCursor = 0;
    const tree = ui.GroupScreen(Screen({ navigation, route }).props);
    const list = find(tree, (node) => node.type === 'FlatList');
    const control = (label) => find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === label);
    assert.equal(tree.props.style.backgroundColor, '#000000');
    assert.equal(list.props.style.backgroundColor, '#000000');
    assert.deepEqual(tree.props.edges, ['top', 'left', 'right']);
    return {
      list, control, search: find(list.props.ListHeaderComponent, (node) => node.type === 'TextInput'),
      rows: list.props.data.map((item) => list.props.renderItem({ item })),
      header: words(list.props.ListHeaderComponent),
    };
  }
  async function flush() { render(); await tick(); render(); await tick(); return render(); }
  return { render, flush, requests, destinations, eligibilityRequests,
    fail: (value) => { failFriends = value; }, failEligibility: (value) => { failEligibility = value; } };
}

test('rendered composer persists multiple selections and updates the share', async () => {
  const app = setup();
  assert.equal(app.render().list.props.ListEmptyComponent.props.loading, true);
  let view = await app.flush();
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  view.rows[0].props.onPress();
  view = await app.flush();
  assert.equal(view.rows[0].props.accessibilityState.checked, true);
  assert.equal(view.rows[0].props.style.borderColor, '#B6FF00');
  assert.equal(view.rows[0].props.style.backgroundColor, '#242C13');
  assert.ok(find(view.rows[0], (node) => node.type === 'Check'));
  assert.match(view.header, /2 participants.*Estimated share per person LKR 50/);
  view.rows[0].props.onPress();
  assert.equal(app.render().rows[0].props.accessibilityState.checked, false);
  view = await app.flush();
  view.rows[0].props.onPress();
  view = await app.flush();
  view.rows[1].props.onPress();
  view = await app.flush();
  assert.equal(view.rows[2].props.disabled, true);
  assert.match(view.header, /3 participants.*LKR 33\.34/);
  view.search.props.onChangeText('Arun');
  view = app.render();
  assert.equal(view.rows.length, 1);
  assert.equal(view.rows[0].props.accessibilityState.checked, true);
  view.search.props.onChangeText('');
  view = app.render();
  const chip = find(view.list.props.ListHeaderComponent, (node) => node.props?.accessibilityLabel === 'Remove Nimali');
  chip.props.onPress();
  view = await app.flush();
  assert.equal(view.rows[0].props.accessibilityState.checked, false);
  assert.equal(view.rows[1].props.accessibilityState.checked, true);
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, false);
  assert.deepEqual(app.requests, []);
});

test('the regular API keeps Group Booking gated without querying eligibility', async () => {
  const app = setup({ enabled: false });
  const view = await app.flush();
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  assert.deepEqual(app.eligibilityRequests, []);
  assert.match(words(view.rows[0]), /Eligibility not checked/);
});

test('an eligibility API error leaves status unchecked and retry restores the actual quote', async () => {
  const app = setup();
  app.failEligibility(true);
  let view = await app.flush();
  const notice = find(view.list.props.ListHeaderComponent, (node) => node.props?.error === 'Wallet eligibility preview is not available yet.');
  assert.ok(notice);
  assert.match(words(view.rows[0]), /Eligibility not checked/);
  assert.equal(view.rows[0].props.disabled, true);
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  app.failEligibility(false);
  notice.props.onRetry();
  view = await app.flush();
  assert.match(words(view.rows[0]), /NimaliAvailable/);
  assert.equal(view.rows[0].props.disabled, false);
});

test('a capability request failure is distinguishable from a deliberate server gate', async () => {
  const app = setup({ failCapabilities: true });
  const view = await app.flush();
  assert.ok(find(view.list.props.ListHeaderComponent, (node) => node.props?.error === 'Could not verify Group Booking availability on this server.'));
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  assert.deepEqual(app.eligibilityRequests, []);
});

test('InvitationNotice renders loading, empty and error states with the real React Native Web View', (t) => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const native = require('react-native-web');
  const { InvitationNotice } = loadComponent('views/components/GroupInvitationUI.js', {
    react: React, 'react-native': native, 'react-native-safe-area-context': hosts,
    'lucide-react-native': hosts, '@react-navigation/native': {}, './BookingHeader': 'BookingHeader', './AppText': native.Text,
  });
  const errors = t.mock.method(console, 'error', () => {});
  renderToStaticMarkup(createElement(native.View, null, ''));
  const isTextNodeWarning = ({ arguments: [message] }) => String(message).includes('Unexpected text node:');
  assert.ok(errors.mock.calls.some(isTextNodeWarning));
  errors.mock.resetCalls();
  const onRetry = () => {};
  renderToStaticMarkup(createElement(InvitationNotice, { loading: true, error: '', onRetry }));
  assert.match(renderToStaticMarkup(createElement(InvitationNotice, { error: '', text: 'No friends.', onRetry })), /No friends/);
  assert.match(renderToStaticMarkup(createElement(InvitationNotice, { error: 'Could not check eligibility.', onRetry })), /Retry/);
  assert.ok(!errors.mock.calls.some(isTextNodeWarning));
});

test('isolated composer sends the server quote key and exact organizer amount', async () => {
  const app = setup({ enabled: true });
  let view = await app.flush();
  view.rows[0].props.onPress();
  view = await app.flush();
  const button = view.control('Confirm & Send Invitations');
  assert.equal(button.props.disabled, false);
  await button.props.onPress();
  assert.deepEqual(app.requests[0].body, {
    podId: 'pod-a', durationId: 'duration-a', startTime: time, requestKey: 'quote-key',
    amountCents: 5000, inviteeCustomerProfileIds: ['profile-a'],
  });
  assert.deepEqual(app.destinations.at(-1), ['BookingHistory', { screen: 'MyBookings' }]);
});

test('unavailable friends remain searchable and locked', async () => {
  const app = setup({ unavailable: ['profile-b'] });
  let screen = await app.flush();
  screen.search.props.onChangeText('Arun');
  screen = app.render();
  assert.equal(screen.rows.length, 1);
  assert.match(words(screen.rows[0]), /ArunUnavailable/);
  assert.equal(screen.rows[0].props.disabled, true);
  assert.ok(find(screen.rows[0], (node) => node.type === 'Lock'));
});

test('one-seat capacity explains disabled rows and exposes the existing pod chooser', async () => {
  const app = setup({ capacity: 1 });
  app.render();
  await tick();
  const view = app.render();
  assert.ok(view.rows.every((row) => row.props.disabled));
  assert.ok(find(view.list.props.ListHeaderComponent, (node) => node.props?.text?.includes('room for one person')));
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  const choosePod = find(view.list.props.ListHeaderComponent, (node) => node.type === 'TouchableOpacity' && words(node) === 'Choose a different pod');
  choosePod.props.onPress();
  assert.equal(app.destinations[0][0], 'PodDetails');
  assert.equal(app.destinations[0][1].selectedTime, time);
  assert.deepEqual(app.requests, []);
});

test('friend fetch failure presents retry and a successful empty response presents the empty state', async () => {
  const app = setup({ friends: [] });
  app.fail(true);
  app.render();
  await tick();
  const failed = app.render().list.props.ListEmptyComponent.props;
  assert.match(failed.error, /Could not load accepted friends/);
  app.fail(false);
  failed.onRetry();
  app.render();
  await tick();
  const empty = app.render().list.props.ListEmptyComponent.props;
  assert.equal(empty.loading, false);
  assert.equal(empty.error, '');
  assert.match(empty.text, /no accepted friends/);
});

test('authenticated tabs open Profile and keep the correct active tab on invitation routes', () => {
  const react = { createElement, Fragment };
  const safeArea = { useSafeAreaInsets: () => ({ bottom: 17, left: 0, right: 0 }) };
  const navbar = loadComponent('views/components/NavigationBar.js', {
    react, 'react-native': hosts, 'react-native-safe-area-context': safeArea, 'lucide-react-native': hosts,
  });
  const modules = {
    react, '@react-navigation/native-stack': { createNativeStackNavigator: () => ({ Navigator: 'Stack', Screen: 'StackScreen' }) },
    '@react-navigation/bottom-tabs': { createBottomTabNavigator: () => ({ Navigator: 'Tabs', Screen: 'TabScreen' }) },
    '../views/components/NavigationBar': navbar, '../viewmodels/useBookingViewModel': { BookingStateProvider: 'BookingStateProvider' },
    '../viewmodels/AuthSessionProvider': { useAuthSession: () => ({ status: 'authenticated' }) },
  };
  for (const name of ['Login', 'Registration', 'Home', 'Booking', 'PodDetails', 'GroupInvitation', 'GroupInvitationsList',
    'GroupInvitationDetails', 'Payment', 'BookingConfirmation', 'Wallet', 'ReviewPayment', 'PaymentSuccess',
    'BookingReceipt', 'AccessPass', 'MyBookings', 'BookingDetails', 'UnavailableTab', 'Profile', 'LinkProvider', 'Friends',
    'WalletHistory', 'Cafe', 'CafeCart', 'CafeOrderTracking', 'CafeReviewPayment',
    'CafeOrderSuccess', 'CafeItemDetails', 'CafeOrders']) modules[`../views/screens/${name}Screen`] = name;
  const { default: AppNavigator } = loadComponent('navigation/AppNavigator.js', modules);
  const root = AppNavigator();
  assert.equal(root.type, 'BookingStateProvider');
  const tabs = find(root, (node) => node.props?.name === 'MainTabs').props.component();
  assert.equal(tabs.type, 'Tabs');
  for (const [alias, tab] of [['Booking', 'Bookings'], ['PodDetials', 'PodDetails']]) {
    const screen = find(root, (node) => node.props?.name === alias);
    assert.ok(screen);
    assert.equal(screen.props.component, find(tabs, (node) => node.props?.name === tab).props.component);
  }
  modules['../viewmodels/AuthSessionProvider'].useAuthSession = () => ({ status: 'anonymous' });
  const guest = AppNavigator();
  assert.equal(guest.type, 'Stack');
  assert.equal(find(guest, (node) => node.props?.name === 'Booking'), undefined);
  assert.ok(find(guest, (node) => node.props?.name === 'Login'));
  const history = find(tabs, (node) => node.props?.name === 'BookingHistory').props.component();
  assert.deepEqual(tabs.props.children.filter((node) => node.props.name === 'Profile').map((node) => node.props.component), ['Profile']);
  assert.equal(find(root, (node) => node.props?.name === 'Profile'), undefined);
  for (const action of ['Friends', 'LinkProvider']) {
    assert.ok(find(root, (node) => node.props?.name === action));
  }
  assert.equal(find(tabs, (node) => node.props?.name === 'GroupInvitation').props.options.sceneStyle.backgroundColor, '#000000');
  assert.equal(history.props.screenOptions.contentStyle.backgroundColor, '#000000');
  for (const name of ['GroupInvitations', 'GroupInvitationDetails']) {
    assert.ok(find(history, (node) => node.props?.name === name));
    assert.equal(find(root, (node) => node.props?.name === name), undefined);
  }
  const routes = tabs.props.children.filter(Boolean).map(({ props }) => ({ key: props.name, name: props.name }));
  assert.equal(new Set(routes.map(({ name }) => name)).size, routes.length);
  for (const [active, label] of [['GroupInvitation', 'Create booking'], ['BookingHistory', 'Bookings'], ['Profile', 'Profile']]) {
    const bar = tabs.props.tabBar({ state: { routes, index: routes.findIndex(({ name }) => name === active) }, navigation: {} });
    const rendered = bar.type(bar.props);
    assert.equal(rendered.props.style.paddingBottom, 17);
    assert.deepEqual(rendered.props.children.map((button) => button.props.accessibilityLabel), ['Home', 'Bookings', 'Create booking', 'Cafe', 'Profile']);
    assert.equal(find(rendered, (node) => node.props?.accessibilityState?.selected).props.accessibilityLabel, label);
  }
  const destinations = [];
  const navigation = { emit: () => ({ defaultPrevented: false }), navigate: (route) => destinations.push(route) };
  const bar = tabs.props.tabBar({ state: { routes, index: routes.findIndex(({ name }) => name === 'Home') }, navigation });
  const profileButton = find(bar.type(bar.props), (node) => node.props?.accessibilityLabel === 'Profile');
  profileButton.props.onPress();
  assert.deepEqual(destinations, ['Profile']);
});

test('Home and New Booking pass the full selection into invitations, and Individual still creates a hold', async () => {
  let holdParams;
  const hold = { id: 'individual-hold' };
  const flow = loadComponent('viewmodels/useBookingFlow.js', {
    react: {
      useCallback: (fn) => fn, useEffect() {}, useRef: (current) => ({ current }),
      useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    },
    'react-native': hosts, '@react-navigation/native': { useIsFocused: () => true, useFocusEffect() {} },
    '../services/bookingHoldService': {
      getActiveBookingHold: () => null, consumeExpiredBookingHold: () => false,
      createBookingHold: async (params) => { holdParams = params; return hold; },
    },
  }).default;
  const params = { selectedPodId: 'pod-a', selectedDateKey: '2026-12-05', durationId: 'duration-a', startTime: time, totalPrice: 100 };
  const booking = { ...params, startOptions: [], isSelectedSlotCurrent: () => true, getPaymentNavigationParams: () => params };
  for (const name of ['Home', 'Bookings', 'Booking']) {
    const calls = [];
    const root = { navigate: (...args) => calls.push(args) };
    const navigation = { getState: () => ({ routes: [{ name }], index: 0 }), getParent: () => name === 'Booking' ? undefined : root, navigate: (...args) => calls.push(args) };
    await flow(navigation, { ...booking, bookingType: 'Group' }, true).continueToPayment();
    assert.deepEqual(calls.pop(), ['GroupInvitation', { ...params, returnTo: name }]);
    await flow(navigation, { ...booking, bookingType: 'Individual' }, true).continueToPayment();
    assert.equal(holdParams, params);
    assert.deepEqual(calls.pop(), ['Payment', { ...params, bookingHold: hold }]);
  }
});

function renderInvitationDetails(booking, services = {}, native = hosts, navigation = { canGoBack: () => false }) {
  const react = {
    createElement, useCallback: (callback) => callback, useEffect() {}, useRef: (current) => ({ current }),
    useState: (initial) => [initial === null ? booking : initial, () => {}],
  };
  const ui = { BookingAvatar: 'Avatar', GroupBookingReview: 'BookingReview', GroupHoldCountdown: 'Countdown', GroupParticipants: 'Participants',
    GroupScreen: 'GroupScreen', InvitationNotice: 'Notice', formatShare: String, invitationDuration: () => '1 hour' };
  const { default: Screen } = loadComponent('views/screens/GroupInvitationDetailsScreen.js', {
    react, 'react-native': native, '../components/AppText': 'AppText', '../components/GroupInvitationUI': ui,
    '../../services/groupBookingService': services, '../../viewmodels/useGroupInvitations': { useFocusedInvitationPolling: () => async () => {} },
  });
  const entry = Screen({ navigation, route: { params: { bookingId: booking.id } } });
  return entry.type(entry.props);
}

test('rendered organizer details offers cancellation and omits acceptance and checkout', () => {
  const booking = {
    id: 'group-a', status: 'PENDING', payment_status: 'PENDING', groupState: 'READY_FOR_PAYMENT',
    hold_expires_at: new Date(Date.now() + 120000).toISOString(), organizer_name: 'Organizer',
    participants: [], viewer: { isOrganizer: true, actionable: true, splitAmount: 50 },
  };
  const tree = renderInvitationDetails(booking);
  assert.match(words(tree), /Cancel Group Booking/);
  assert.doesNotMatch(words(tree), /Accept Invitation|Continue to Payment/);
  assert.equal(find(tree, (node) => node.type === 'Countdown').props.expiresAt, booking.hold_expires_at);
});

test('rendered updated requests give the organizer and friend the same deadline and individual revised-share actions', async () => {
  const confirmationDeadline = new Date(Date.now() + 120000).toISOString();
  const booking = {
    id: 'group-a', status: 'PENDING', payment_status: 'PENDING', groupState: 'INVITING',
    participants: [], viewer: { isOrganizer: false, actionable: true, invitationStatus: 'PENDING', invitationId: 'invite', splitAmount: '50.01', walletEligible: true, deadline: confirmationDeadline },
    workflow: { protocol_version: 2, phase: 'INVITING', round_number: 2, confirmation_expires_at: confirmationDeadline,
      invitation_expires_at: confirmationDeadline, participants: [{ id: 'invite', original_share: '33.34' }] },
  };
  const requests = [];
  for (const isOrganizer of [false, true]) {
    const tree = renderInvitationDetails({ ...booking, viewer: { ...booking.viewer, isOrganizer } },
      { async respondToGroupInvitation(...args) { requests.push(args); } });
    assert.equal(find(tree, (node) => node.type === 'Countdown').props.expiresAt, confirmationDeadline);
    assert.doesNotMatch(words(tree), /Send Updated|Round 0?[12]|First Round|Second Round/);
    assert.ok(find(tree, (node) => node.type === 'BookingReview'));
    const accept = find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === 'Accept Updated Share');
    assert.ok(find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === 'Decline Booking'));
    await accept.props.onPress();
  }
  assert.deepEqual(requests, Array(2).fill(['group-a', 'ACCEPTED', { round: 2, amountCents: 5001 }]));
});

test('the organizer must confirm rejection of their revised share in a native dialog', async () => {
  const now = Date.now();
  const calls = [];
  let options;
  const native = new Proxy({ Platform: { OS: 'android' }, Alert: { alert(_title, _description, buttons) { options = buttons; } } }, {
    get: (target, name) => target[name] || name,
  });
  const booking = {
    id: 'group-a', status: 'PENDING', payment_status: 'PENDING', participants: [],
    workflow: { protocol_version: 2, round_number: 2, phase: 'INVITING',
      invitation_expires_at: new Date(now - 1000).toISOString(), confirmation_expires_at: new Date(now + 120000).toISOString() },
    viewer: { isOrganizer: true, actionable: true, walletEligible: true, invitationStatus: 'PENDING', splitAmount: 50 },
  };
  const tree = renderInvitationDetails(booking, { async respondToGroupInvitation(...args) { calls.push(args); } }, native);
  find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === 'Decline Booking').props.onPress();
  assert.deepEqual(calls, []);
  assert.equal(options[0].style, 'cancel');
  await options[1].onPress();
  assert.deepEqual(calls, [['group-a', 'DECLINED', { round: 2 }]]);
});

test('zero-balance invitations disable acceptance in both rounds and allow confirmed rejection on Expo Web', async (t) => {
  const calls = [];
  let confirmed = false;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'confirm');
  Object.defineProperty(globalThis, 'confirm', { configurable: true, value: () => confirmed });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'confirm', original);
    else delete globalThis.confirm;
  });
  const web = { ...Object.fromEntries(['ActivityIndicator', 'RefreshControl', 'ScrollView', 'TouchableOpacity', 'View'].map((name) => [name, name])), Platform: { OS: 'web' } };
  const deadline = new Date(Date.now() + 120000).toISOString();
  for (const round of [1, 2]) {
    const booking = {
      id: 'group-a', status: 'PENDING', payment_status: 'PENDING', groupState: 'INVITING', participants: [],
      viewer: { actionable: true, invitationStatus: 'PENDING', splitAmount: 50, walletEligible: false },
      workflow: { protocol_version: 2, phase: 'INVITING', round_number: round, invitation_expires_at: deadline, confirmation_expires_at: deadline },
    };
    const tree = renderInvitationDetails(booking, { async respondToGroupInvitation(...args) { calls.push(args); } }, web);
    const accept = find(tree, (node) => node.type === 'TouchableOpacity' && /^Accept /.test(words(node)));
    const reject = find(tree, (node) => node.type === 'TouchableOpacity' && /^Decline /.test(words(node)));
    assert.equal(accept.props.disabled, true);
    assert.match(words(tree), /Your wallet does not cover this share/);
    await accept.props.onPress();
    confirmed = false;
    await reject.props.onPress();
    assert.equal(calls.length, round - 1);
    confirmed = true;
    await reject.props.onPress();
    assert.deepEqual(calls.at(-1), ['group-a', 'DECLINED', { round }]);
  }
  const owner = renderInvitationDetails({ id: 'group-a', status: 'PENDING', payment_status: 'PENDING', participants: [],
    hold_expires_at: deadline, viewer: { isOrganizer: true } }, { async cancelGroupBooking(id) { calls.push(id); } }, web,
  { popTo(screen) { calls.push(screen); } });
  await find(owner, (node) => node.type === 'TouchableOpacity' && words(node) === 'Cancel Group Booking').props.onPress();
  assert.deepEqual(calls.slice(-2), ['group-a', 'MyBookings']);
});

test('Wallet screen displays verified zero and funded balances and labels failed balance reads', async () => {
  for (const fixture of [{ balance: 0 }, { balance: 99700.25 }, { balance: 2500, failLedger: true }, {}]) {
    let cursor = 0;
    let focus;
    const state = [];
    const react = {
      createElement, useCallback: (fn) => fn, useEffect() {},
      useState(initial) {
        const key = cursor++;
        if (!(key in state)) state[key] = initial;
        return [state[key], (value) => { state[key] = value; }];
      },
    };
    const client = { async get(url) {
      if (url === '/wallet' && fixture.balance === undefined) throw new Error('Wallet endpoint unavailable');
      if (url !== '/wallet' && fixture.failLedger) throw new Error('Ledger unavailable');
      return { data: { data: url === '/wallet' ? { balance: fixture.balance, currency: 'LKR' } : { transactions: [] } } };
    } };
    const viewModel = loadComponent('viewmodels/useWalletViewModel.js', {
      '../features/payments/walletAttempt': { walletAttempt: async () => null },
      react, '@react-navigation/native': { useFocusEffect: (fn) => { focus = fn; } },
      '@react-native-async-storage/async-storage': {}, '../config/api': {}, '../services/api/apiClient': client,
    });
    const { default: Wallet } = loadComponent('views/screens/WalletScreen.js', {
      react, 'react-native': hosts, 'lucide-react-native': hosts, 'react-native-safe-area-context': hosts,
      '../components/AppText': 'AppText', '../components/AddMoneyModal': 'AddMoneyModal',
      '../../viewmodels/useWalletViewModel': viewModel, '../../services/api/apiClient': client,
    });
    const render = () => { cursor = 0; return Wallet({ navigation: {} }); };
    render(); focus(); await tick();
    const content = words(render());
    if (fixture.balance === undefined) {
      assert.match(content, /Balance unavailable.*Could not load wallet\. Check your connection and try again\./);
      assert.match(content, /Retry/);
      assert.doesNotMatch(content, /Wallet endpoint unavailable/);
      assert.doesNotMatch(content, /Rs\. 0\.00/);
    } else {
      assert.ok(content.includes(`Rs. ${fixture.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}`));
      if (fixture.failLedger) assert.match(content, /Could not load wallet transactions/);
    }
  }
});
