const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { createElement } = require('react');
const { transformFileSync } = require('@babel/core');

// Render the real JSX and view model with native hosts and HTTP stubbed.
function loadComponent(file, modules) {
  const filename = path.resolve(__dirname, '../src', file);
  const { code } = transformFileSync(filename, {
    configFile: false, babelrc: false,
    plugins: ['@babel/plugin-transform-react-jsx', '@babel/plugin-transform-modules-commonjs'],
  });
  const result = { exports: {} };
  new Function('require', 'module', 'exports', code)((id) => {
    if (Object.hasOwn(modules, id)) return modules[id];
    return require(id.startsWith('.') ? path.resolve(path.dirname(filename), id) : id);
  }, result, result.exports);
  return result.exports;
}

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

function setup({ capacity = 3, friends = FRIENDS, unavailable = [] } = {}) {
  let cursor = 0;
  let focusCursor = 0;
  let failFriends = false;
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
      const data = url.endsWith('/friends') ? friends : url === '/pods'
        ? [{ id: 'pod-a', name: 'FitPod', isAvailable: true, capacity }]
        : { slots: [{ startTime: time, endTime: '2026-12-05T11:00:00.000Z', price: 100 }] };
      return { data: { data } };
    },
    async post(url, body) {
      if (url.endsWith('/eligibility')) {
        return { data: { data: friends.map(({ id, name }) => ({ id, name, available: !unavailable.includes(id) })) } };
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
  return { render, requests, destinations, fail: (value) => { failFriends = value; } };
}

test('rendered composer persists multiple selections and previews the share while sending is gated', async () => {
  const app = setup();
  assert.equal(app.render().list.props.ListEmptyComponent.props.loading, true);
  await tick();
  let view = app.render();
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  view.rows[0].props.onPress();
  view = app.render();
  assert.equal(view.rows[0].props.accessibilityState.checked, true);
  assert.equal(view.rows[0].props.style.borderColor, '#B6FF00');
  assert.equal(view.rows[0].props.style.backgroundColor, '#242C13');
  assert.ok(find(view.rows[0], (node) => node.type === 'Check'));
  assert.match(view.header, /2 participants.*Estimated share for 3 LKR 33\.34/);
  view.rows[0].props.onPress();
  assert.equal(app.render().rows[0].props.accessibilityState.checked, false);
  view = app.render();
  view.rows[0].props.onPress();
  view.rows[1].props.onPress();
  view = app.render();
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
  view = app.render();
  assert.equal(view.rows[0].props.accessibilityState.checked, false);
  assert.equal(view.rows[1].props.accessibilityState.checked, true);
  assert.equal(view.control('Confirm & Send Invitations').props.disabled, true);
  assert.deepEqual(app.requests, []);
});

test('unavailable friends remain searchable and locked', async () => {
  const app = setup({ unavailable: ['profile-b'] });
  app.render();
  await tick();
  let screen = app.render();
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

test('invitation routes render with the real five-button tab bar and correct active tab', () => {
  const react = { createElement };
  const safeArea = { useSafeAreaInsets: () => ({ bottom: 17, left: 0, right: 0 }) };
  const navbar = loadComponent('views/components/NavigationBar.js', {
    react, 'react-native': hosts, 'react-native-safe-area-context': safeArea, 'lucide-react-native': hosts,
  });
  const modules = {
    react, '@react-navigation/native-stack': { createNativeStackNavigator: () => ({ Navigator: 'Stack', Screen: 'StackScreen' }) },
    '@react-navigation/bottom-tabs': { createBottomTabNavigator: () => ({ Navigator: 'Tabs', Screen: 'TabScreen' }) },
    '../views/components/NavigationBar': navbar, '../viewmodels/useBookingViewModel': { BookingStateProvider: 'BookingStateProvider' },
  };
  for (const name of ['Login', 'Registration', 'Home', 'Booking', 'PodDetails', 'GroupInvitation', 'GroupInvitationsList',
    'GroupInvitationDetails', 'Payment', 'BookingConfirmation', 'Wallet', 'ReviewPayment', 'PaymentSuccess',
    'AccessPass', 'MyBookings', 'BookingDetails', 'UnavailableTab']) modules[`../views/screens/${name}Screen`] = name;
  const { default: AppNavigator } = loadComponent('navigation/AppNavigator.js', modules);
  const root = AppNavigator();
  const tabs = find(root, (node) => node.props?.name === 'MainTabs').props.component().props.children;
  const history = find(tabs, (node) => node.props?.name === 'BookingHistory').props.component();
  assert.equal(find(tabs, (node) => node.props?.name === 'GroupInvitation').props.options.sceneStyle.backgroundColor, '#000000');
  assert.equal(history.props.screenOptions.contentStyle.backgroundColor, '#000000');
  for (const name of ['GroupInvitations', 'GroupInvitationDetails']) {
    assert.ok(find(history, (node) => node.props?.name === name));
    assert.equal(find(root, (node) => node.props?.name === name), undefined);
  }
  const routes = tabs.props.children.filter(Boolean).map(({ props }) => ({ key: props.name, name: props.name }));
  for (const [active, label] of [['GroupInvitation', 'Create booking'], ['BookingHistory', 'Bookings']]) {
    const bar = tabs.props.tabBar({ state: { routes, index: routes.findIndex(({ name }) => name === active) }, navigation: {} });
    const rendered = bar.type(bar.props);
    assert.equal(rendered.props.style.paddingBottom, 17);
    assert.deepEqual(rendered.props.children.map((button) => button.props.accessibilityLabel), ['Home', 'Bookings', 'Create booking', 'Cafe', 'Profile']);
    assert.equal(find(rendered, (node) => node.props?.accessibilityState?.selected).props.accessibilityLabel, label);
  }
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
  for (const name of ['Home', 'Bookings']) {
    const calls = [];
    const root = { navigate: (...args) => calls.push(args) };
    const navigation = { getState: () => ({ routes: [{ name }], index: 0 }), getParent: () => root, navigate: (...args) => calls.push(args) };
    await flow(navigation, { ...booking, bookingType: 'Group' }, true).continueToPayment();
    assert.deepEqual(calls.pop(), ['GroupInvitation', { ...params, returnTo: name }]);
    await flow(navigation, { ...booking, bookingType: 'Individual' }, true).continueToPayment();
    assert.equal(holdParams, params);
    assert.deepEqual(calls.pop(), ['Payment', { ...params, bookingHold: hold }]);
  }
});

test('rendered organizer details offers cancellation and omits acceptance and checkout', () => {
  const booking = {
    id: 'group-a', status: 'PENDING', payment_status: 'PENDING', groupState: 'READY_FOR_PAYMENT',
    hold_expires_at: new Date(Date.now() + 120000).toISOString(), organizer_name: 'Organizer',
    participants: [], viewer: { isOrganizer: true, actionable: true, splitAmount: 50 },
  };
  const react = {
    createElement, useCallback: (callback) => callback, useEffect() {}, useRef: (current) => ({ current }),
    useState: (initial) => [initial === null ? booking : initial, () => {}],
  };
  const ui = { BookingAvatar: 'Avatar', GroupConfirmationReview: 'Review', GroupHoldCountdown: 'Countdown', GroupParticipants: 'Participants',
    GroupScreen: 'GroupScreen', InvitationNotice: 'Notice', formatShare: String, invitationDuration: () => '1 hour' };
  const { default: Screen } = loadComponent('views/screens/GroupInvitationDetailsScreen.js', {
    react, 'react-native': hosts, '../components/AppText': 'AppText', '../components/GroupInvitationUI': ui,
    '../../services/groupBookingService': {}, '../../viewmodels/useGroupInvitations': { useFocusedInvitationPolling: () => async () => {} },
  });
  const entry = Screen({ navigation: {}, route: { params: { bookingId: booking.id } } });
  const tree = entry.type(entry.props);
  assert.match(words(tree), /Cancel Group Booking/);
  assert.doesNotMatch(words(tree), /Accept Invitation|Continue to Payment/);
  assert.equal(find(tree, (node) => node.type === 'Countdown').props.expiresAt, booking.hold_expires_at);
});
