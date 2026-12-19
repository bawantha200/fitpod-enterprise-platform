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
    '../../services/api/apiClient': {},
    '../../viewmodels/useHomeViewModel': () => ({}),
    '../../viewmodels/useBookingViewModel': () => booking,
    '../../viewmodels/useBookingFlow': () => ({ pickerProps: {} }),
    '../../services/bookingHoldService': {},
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

test('Registration Log In link uses the navigator passed to the screen', () => {
  const { default: RegistrationScreen } = load('views/screens/RegistrationScreen.js', {
    ...common,
    '../../config/api': { API_BASE_URL: 'http://127.0.0.1:1/api' },
    '../../services/authSessionService': {},
    '../../viewmodels/AuthSessionProvider': { useAuthSession: () => ({}) },
  });
  const destinations = [];
  const tree = RegistrationScreen({ navigation: { navigate: (screen) => destinations.push(screen) } });
  const link = find(tree, (node) => node.type === 'TouchableOpacity' && words(node) === 'Log In');
  link.props.onPress();
  assert.deepEqual(destinations, ['Login']);
});
