const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const { Children, Fragment, cloneElement, createElement, isValidElement } = require('react');
const { transformFileSync } = require('@babel/core');

const hosts = new Proxy({}, { get: (_, name) => name });

function load(file, modules) {
  const filename = path.resolve(__dirname, '../../src', file);
  const { code } = transformFileSync(filename, {
    configFile: false, babelrc: false,
    plugins: [require('@babel/plugin-transform-react-jsx'), require('@babel/plugin-transform-modules-commonjs')],
  });
  const result = { exports: {} };
  const resolve = createRequire(filename);
  new Function('require', 'module', 'exports', code)((id) => (
    Object.hasOwn(modules, id) ? modules[id] : resolve(id)
  ), result, result.exports);
  return result.exports;
}

function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
  if (!node || typeof node !== 'object') return undefined;
  return predicate(node) ? node : find(node.props?.children, predicate);
}

function words(node) {
  if (Array.isArray(node)) return node.map(words).join('');
  return node && typeof node === 'object' ? words(node.props?.children) : String(node ?? '');
}

function countElements(node, predicate) {
  if (Array.isArray(node)) return node.reduce((count, child) => count + countElements(child, predicate), 0);
  if (!isValidElement(node)) return 0;
  return Number(predicate(node)) + countElements(node.props.children, predicate);
}

async function renderScreen(file, apiClient, route = {}, passHooks) {
  let slot = 0;
  let focusSlot = 0;
  const state = [];
  const mount = [];
  const cleanups = [];
  const requests = [];
  const appStateListeners = new Set();
  const react = {
    createElement, Fragment, memo: (component) => component,
    useState(initial) {
      const key = slot++;
      if (!(key in state)) state[key] = typeof initial === 'function' ? initial() : initial;
      return [state[key], (value) => { state[key] = typeof value === 'function' ? value(state[key]) : value; }];
    },
    useRef(initial) { const key = slot++; return state[key] ??= { current: initial }; },
    useMemo(factory) { return factory(); }, useCallback(callback) { return callback; }, useEffect() {},
  };
  const native = new Proxy({ AppState: { currentState: 'active', addEventListener(_, listener) {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  } } }, {
    get: (target, name) => target[name] || name,
  });
  const navigationHooks = { useIsFocused: () => true, useFocusEffect: (callback) => { mount[focusSlot++] ??= callback; } };
  const client = {
    get(...args) { const request = apiClient.get(...args); requests.push(request); return request; },
    post(...args) { const request = apiClient.post(...args); requests.push(request); return request; },
  };
  const service = load('services/groupBookingService.js', { './api/apiClient': client });
  const common = { react, 'react-native': native, '@react-navigation/native': navigationHooks, 'lucide-react-native': hosts,
    'react-native-safe-area-context': hosts, './AppText': 'AppText', './BookingHeader': 'BookingHeader' };
  const viewModel = load('viewmodels/useGroupInvitations.js', { ...common, '../services/groupBookingService': service });
  const ui = load('views/components/GroupInvitationUI.js', common);
  const card = load('views/components/BookingHistoryCard.js', { ...common, './GroupInvitationUI': ui }).default;
  const accessPassCard = load('views/components/AccessPassCard.js', common).default;
  const paidCancellation = load('views/components/PaidBookingCancellation.js', common).default;
  const screen = load(`views/screens/${file}.js`, { ...common,
    '../components/AppText': 'AppText', '../components/BookingHeader': 'BookingHeader', '../components/GroupInvitationUI': ui,
    '../components/BookingHistoryCard': card, '../components/BookingHistoryFilters': 'Filters', '../components/BookingHistorySummary': 'Summary',
    '../components/AccessPassCard': accessPassCard,
    '../../viewmodels/AuthSessionProvider': { useAuthSession: () => ({ status: 'authenticated', user: { id: 'viewer' } }) },
    '../../features/booking/useDemoPass': passHooks || { useDemoPass: () => ({active:false}) },
    '../components/PaidBookingCancellation': paidCancellation,
    '../../services/api/apiClient': client, '../../services/groupBookingService': service, '../../viewmodels/useGroupInvitations': viewModel,
  }).default;
  const destinations = [];
  const navigation = { navigate: (...args) => destinations.push(args) };
  function renderBookingDetailsChildren(node) {
    if (Array.isArray(node)) return node.map(renderBookingDetailsChildren);
    if (!isValidElement(node) || node.type === accessPassCard) return node;
    if (node.type.name === 'InlinePass') return node.type(node.props).props.children[0];
    const children = typeof node.type === 'function' ? node.type(node.props) : node.props.children;
    if (node.type === paidCancellation && !node.props.preview) return null;
    return cloneElement(node, null, renderBookingDetailsChildren(children));
  }
  function render() {
    slot = 0;
    focusSlot = 0;
    const tree = screen({ navigation, route });
    if (file === 'BookingDetailsScreen') return renderBookingDetailsChildren(tree.type(tree.props));
    return file === 'GroupInvitationDetailsScreen' ? tree.type(tree.props) : tree;
  }
  try {
    let tree = render();
    let mounted = 0;
    while (mounted < mount.length) {
      const effects = mount.slice(mounted);
      mounted = mount.length;
      cleanups.push(...effects.map((effect) => effect()));
      await new Promise(setImmediate);
      await Promise.all(requests);
      await new Promise(setImmediate);
      tree = render();
    }
    const screenAppStateListener = appStateListeners.values().next().value;
    return { tree, destinations, render, emitAppState: (state) => screenAppStateListener?.(state) };
  } finally { cleanups.forEach((cleanup) => cleanup?.()); }
}

async function assertReviewRendered(client, bookingId, deadline) {
  const { tree: history } = await renderScreen('MyBookingsScreen', client);
  const list = find(history, (node) => node.type === 'FlatList');
  assert.match(words(list.props.ListHeaderComponent), /You have 1 pending invitation/);
  assert.equal(list.props.data.filter((item) => item.id === bookingId).length, 1);

  const invitations = await renderScreen('GroupInvitationsListScreen', client);
  const received = find(invitations.tree, (node) => node.type === 'FlatList');
  const item = received.props.data.find((row) => row.booking_id === bookingId);
  assert.equal(item.actionable, true);
  assert.equal(item.group_deadline, deadline);
  const row = received.props.renderItem({ item });
  assert.match(words(row), /Booking Review/);
  row.props.onPress();
  const [[screen, params]] = invitations.destinations;
  assert.equal(screen, 'GroupInvitationDetails');

  const detail = await renderScreen('GroupInvitationDetailsScreen', client, { params });
  assert.equal(detail.tree.props.title, 'Booking Review');
  assert.match(words(detail.tree), /Accept Updated Share/);
  assert.match(words(detail.tree), /Decline Booking/);
  assert.equal(find(detail.tree, (node) => node.props.expiresAt === deadline).props.expiresAt, deadline);
  const review = find(detail.tree, (node) => node.type?.name === 'GroupBookingReview');
  const summary = words(review.type(review.props));
  assert.match(summary, /Previous share.+Updated Share/);
  assert.doesNotMatch(summary, /Round 0?[12]/);
}

async function assertConfirmedHistoryRendered(client, bookingId) {
  const { tree, destinations } = await renderScreen('MyBookingsScreen', client);
  const list = find(tree, (node) => node.type === 'FlatList');
  const matches = list.props.data.filter((item) => item.id === bookingId);
  assert.equal(matches.length, 1);
  const card = list.props.renderItem({ item: matches[0] });
  const rendered = card.type(card.props);
  assert.match(words(rendered), /Confirmed/);
  assert.match(words(rendered), /Your share/);
  rendered.props.onPress();
  assert.deepEqual(destinations, [['BookingDetails', { bookingId }]]);
}

async function assertAccessPassRendered(client, bookingId, passcode, { status = passcode ? 'ACTIVE' : 'ACCESS_DENIED' } = {}) {
  const values = [], requests = [];
  let slot = 0, mount, cleanup;
  const react = {
    useState(initial) {
      const i = slot++;
      if (!(i in values)) values[i] = initial;
      return [values[i], value => { values[i] = typeof value === 'function' ? value(values[i]) : value; }];
    },
    useRef(initial) { return values[slot++] ??= {current:initial}; },
    useEffect(effect) { mount ??= effect; },
  };
  const api = {get(path, options) {
    const request = client.get(path, options);
    requests.push({path, request});
    return request;
  }};
  const hooks = load('features/booking/useDemoPass.js', {react,'../../services/api/apiClient':api});
  const passHooks = {...hooks, useDemoPass(...args) { slot=0; return hooks.useDemoPass(...args); }};
  const { render, destinations } = await renderScreen('BookingDetailsScreen', client, {params:{bookingId}}, passHooks);
  try {
    cleanup = mount();
    await requests[0].request;
    assert.deepEqual(requests.map(r=>r.path), ['/bookings/'+bookingId+'/access/status']);
    const tree = render();
    await checkInlineCard(tree, render, destinations, requests, bookingId, status, passcode);
  } finally { cleanup?.(); }
}

async function checkInlineCard(tree, render, destinations, requests, bookingId, status, passcode) {
  const isPassCard = (node) => node.type?.name === 'AccessPassCard';
  const scroll = find(tree, (node) => node.type === 'ScrollView');
  const details = Children.toArray(scroll.props.children).find((node) => node.type === Fragment);
  const [upper, bookingInfo, paymentInfo, groupStatus] = Children.toArray(details.props.children);
  assert.equal(upper.type, 'View');
  assert.equal(upper.props.className, 'mt-1 mb-4');
  assert.equal(countElements(tree, isPassCard), 1, 'Booking Details must render exactly one Access Pass card');
  const [card] = Children.toArray(upper.props.children);
  assert.ok(isPassCard(card), 'The pass must be the first element in the upper section');
  assert.match(words(bookingInfo), /Booking Information/);
  assert.match(words(paymentInfo), /Payment Information/);
  if (groupStatus) {
    assert.match(words(groupStatus), /Group Booking/);
    assert.match(words(groupStatus), /Participants/);
  }
  assert.equal(card.props.statusLabel, status);
  assert.equal(card.props.canRevealPasscode, Boolean(passcode));
  const cardText = words(card.type(card.props));
  assert.doesNotMatch(words(tree), /View Access Pass/);
  if (!passcode) {
    if (status === 'UNAVAILABLE') assert.match(cardText, /Access pass is not available/);
    assert.equal(card.props.onTogglePasscode, undefined);
    return;
  }
  assert.match(cardText, /FITPOD \/ DIGITAL PASS/);
  assert.equal(card.props.passcodeVisible, false);
  card.props.onTogglePasscode();
  assert.equal(requests[1].path, '/bookings/'+bookingId+'/access');
  await requests[1].request;
  const revealedCard = find(render(), isPassCard);
  assert.equal(revealedCard.props.bookingId, bookingId);
  assert.equal(revealedCard.props.passcodeVisible, true);
  assert.ok(revealedCard.props.passcode === passcode);
  assert.deepEqual(destinations, []);
}

module.exports = { assertReviewRendered, assertConfirmedHistoryRendered, assertAccessPassRendered, load, find, words, renderScreen };
