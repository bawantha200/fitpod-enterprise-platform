const assert = require('node:assert/strict');
const test = require('node:test');
const { createElement, Fragment } = require('react');
const { find, load, words } = require('./helpers/groupBookingApiRender');

const hosts = new Proxy({}, { get: (_, name) => name });
const common = {
  react: {
    createElement, Fragment,
    useState: (initial) => [initial, () => {}],
    useRef: (initial) => ({ current: initial }),
    useEffect() {},
  },
  'react-native': new Proxy({ Platform: { OS: 'android' }, Alert: { alert() {} } }, {
    get: (target, name) => target[name] || name,
  }),
  'lucide-react-native': hosts,
  'react-native-safe-area-context': hosts,
};

test('Home renders while pods load and shows the selected pod once after loading', (t) => {
  const booking = { selectedPod: null, podsLoading: true, formatDate: () => '09 Dec 2026' };
  const alert = t.mock.method(common['react-native'].Alert, 'alert');
  const { default: HomeScreen } = load('views/screens/HomeScreen.js', {
    ...common,
    '../components/AppText': 'AppText',
    '../components/CustomCalendar': 'CustomCalendar',
    '../components/StealthTimePicker': 'StealthTimePicker',
    '../../viewmodels/useHomeViewModel': () => ({}),
    '../../viewmodels/useBookingViewModel': () => booking,
    '../../viewmodels/useBookingFlow': () => ({ pickerProps: {} }),
  });
  const destinations = [];
  const routeNames = ['Home', 'Wallet'];
  const navigation = { getState: () => ({ routeNames }), navigate: (screen) => destinations.push(screen) };

  const loading = HomeScreen({ navigation });
  assert.match(words(loading), /FitPod Private Fitness Pod/);
  assert.match(words(loading), /Loading available pods/);

  booking.selectedPod = { id: 'pod-1', name: 'Colombo Pod', location: 'Colombo' };
  booking.podsLoading = false;
  const ready = HomeScreen({ navigation });
  assert.equal((words(ready).match(/Colombo Pod/g) || []).length, 1);

  const wallet = find(ready, (node) => node.props.accessibilityLabel === 'Wallet');
  wallet.props.onPress();
  assert.deepEqual(destinations, ['Wallet']);
  routeNames.pop();
  wallet.props.onPress();
  assert.equal(alert.mock.calls[0]?.arguments[0], 'Screen Not Available');
});

test('Registration Sign In link uses the navigator passed to the screen', () => {
  const { default: RegistrationScreen } = load('views/screens/RegistrationScreen.js', {
    ...common,
    '../../services/api/apiClient': {},
    '../../services/authSessionService': {},
    '../../viewmodels/AuthSessionProvider': { useAuthSession: () => ({}) },
  });
  const destinations = [];
  const tree = RegistrationScreen({ navigation: { navigate: (screen) => destinations.push(screen) } });
  const link = find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === 'Sign In');
  link.props.onPress();
  assert.deepEqual(destinations, ['Login']);
});

test('registration sends normalized fields and hands a successful session to the provider', async () => {
  const form = [' Customer ', ' ', ' CUSTOMER@example.invalid ', 'test-only', 'test-only', false, false, true, false];
  const requests = [];
  const sessions = [];
  const user = { id: 'customer' };
  const { default: RegistrationScreen } = load('views/screens/RegistrationScreen.js', {
    ...common,
    react: { ...common.react, useState: () => [form.shift(), () => {}] },
    '../../services/api/apiClient': { post: async (url, body) => {
      requests.push([url, body]);
      return { status: 201, data: { success: true, data: { token: 'fixture', user } } };
    } },
    '../../services/authSessionService': {
      reserveAuthSessionRevision: () => 42,
      isAuthSessionRevisionCurrent: revision => revision === 42,
    },
    '../../viewmodels/AuthSessionProvider': {
      useAuthSession: () => ({ establishSession: (...args) => sessions.push(args) }),
    },
  });
  const tree = RegistrationScreen({ navigation: {} });
  const submit = find(tree, node => node.type === 'TouchableOpacity' && node.props.onPress?.name === 'handleRegister');
  await submit.props.onPress();
  assert.deepEqual(requests, [['/auth/register', {
    name: 'Customer', phone: null, email: 'customer@example.invalid', password: 'test-only', userType: 'CUSTOMER',
  }]]);
  assert.deepEqual(sessions, [['fixture', user, true, 42]]);
});

test('Payment renders with the real view model and hook and delegates cancellation to the confirmation dialog', t => {
  const react = { ...common.react, useMemo: fn => fn(), useCallback: fn => fn,
    useState: value => [typeof value === 'function' ? value() : value, () => {}] };
  const vm = load('viewmodels/usePaymentViewModel.js', { react });
  const hook = load('features/booking/useBookingPayment.js', {
    react, 'react-native': common['react-native'], '@react-navigation/native': { useFocusEffect() {} },
    '../../viewmodels/usePaymentViewModel': vm, '../../services/bookingPayhereService': {},
    '../../services/bookingHoldService': {}, '../../services/walletService': {}, './bookingPaymentApi': {},
  });
  const alert = t.mock.method(common['react-native'].Alert, 'alert');
  const { default: Payment } = load('views/screens/PaymentScreen.js', {
    ...common, react, '../components/AppText': 'AppText',
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) },
    '../../features/booking/useBookingPayment': hook,
    '../components/AddMoneyModal': 'AddMoneyModal',
    '../../viewmodels/useWalletViewModel': () => ({ addMoney: { visible: false } }),
  });
  const tree = Payment({ navigation: {}, route: { params: {
    selectedPod: { name: 'Test Pod', hourlyRate: 100 }, selectedTime: '09:15 AM',
    selectedDate: '19/12/2026', duration: 1, bookingHold: { id: 'demo', total_amount: 100, hold_expires_at: '2099-01-01' },
  } } });
  assert.match(words(tree), /Test Pod/);
  assert.match(words(tree), /10:15 AM/);
  const cancel = find(tree, node => node.type === 'TouchableOpacity' && /cancel booking/i.test(words(node)));
  cancel.props.onPress();
  assert.equal(alert.mock.calls[0].arguments[0], 'Cancel booking');
  assert.equal(alert.mock.calls[0].arguments[2][1].style, 'destructive');
});
