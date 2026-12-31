import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers';
import {
  avoidChatbotLauncherOverlap,
  CHATBOT_LAUNCHER_POSITION_KEY,
  clampChatbotLauncherPosition,
  defaultChatbotLauncherPosition,
  hasChatbotLauncherDragExceededThreshold,
  MAX_QUESTION_LENGTH,
  parseChatbotLauncherPositionPreference,
  snapChatbotLauncherToEdge,
  createWelcomeMessage,
  createMessage,
  getChatbotBranding,
  customerChatIdentity,
  isCustomerChatRoute,
  validateChatQuestion,
} from '../src/customer/features/chatbot/models/chatbotModel.js';
import { createCustomerChatbotApi } from '../src/customer/features/chatbot/services/chatbotApi.js';

test('Web Close and launcher X reset, Minimize only hides, and late messages cannot repopulate chat', async () => {
  const source = readFileSync(new URL('../src/customer/features/chatbot/views/components/CustomerChatbot.jsx', import.meta.url), 'utf8');
  assert.match(source, /onClick=\{closeChat\} aria-label="Close chat"/);
  assert.match(source, /if \(isOpen\) closeChat\(\)/);
  assert.match(source, /onClick=\{\(\) => setIsOpen\(false\)\} aria-label="Minimize chat"/);
  const hook = readFileSync(new URL('../src/customer/features/chatbot/viewmodels/useChatbotViewModel.js', import.meta.url), 'utf8');
  const state = [];
  let cursor, finish, signal;
  const api = {
    startAgeSession: async () => ({ sessionId: 'verified' }),
    confirmAgeSession: async () => ({ confirmed: true, expiresAt: new Date(Date.now() + 60000).toISOString() }),
    sendMessage: request => new Promise(resolve => { signal = request.signal; finish = resolve; }),
  };
  const renderHook = runInNewContext(hook.replace(/^import .*$/gm, '').replace('export default ', '') + '\nuseChatbotViewModel', {
    createMessage, createWelcomeMessage, validateChatQuestion, AbortController,
    createCustomerChatbotApi: () => api, apiClient: {}, useMemo: fn => fn(), useCallback: fn => fn, useEffect: () => {},
    useRef(initial) { return state[cursor++] ??= { current: initial }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
  });
  const render = () => { cursor = 0; return renderHook('guest', { welcomeMessage: 'Welcome back!' }); };
  await render().confirmAge();
  render().sendQuestion('About FitPod?');
  render().setQuestion('draft');
  let open = true;
  const context = { model: render(), setIsOpen: value => { open = value; } };
  runInNewContext(source.match(/onClick=\{\(\) => (setIsOpen\(false\))\} aria-label="Minimize chat"/)[1], context);
  assert.equal(open, false);
  assert.equal(render().messages.length, 2);
  assert.equal(render().question, 'draft');
  assert.equal(signal.aborted, false);
  open = true;
  runInNewContext(source.match(/const closeChat = \(\) => \{([^}]+)\}/)[1], context);
  assert.equal(open, false);
  assert.equal(signal.aborted, true);
  finish({ answer: 'late response' });
  await new Promise(setImmediate);
  const fresh = render();
  assert.equal(fresh.messages.length, 1);
  assert.equal(fresh.messages[0].text, 'Welcome back!');
  assert.equal(fresh.question, '');
  assert.equal(fresh.isLoading, false);
  assert.equal(fresh.ageConfirmed, true);
  fresh.retry();
  assert.equal(render().isLoading, false);
});

test('the single host route matcher includes public and authenticated customer routes only', () => {
  for (const route of ['/', '/about', '/services', '/our-pod', '/contact', '/faq', '/cafe', '/cafe-order/menu', '/wallet', '/customer/home', '/customer/bookings/123']) {
    assert.equal(isCustomerChatRoute(route), true, route);
  }
  for (const route of ['/login', '/admin', '/admin/home', '/staff', '/staff/home', '/unknown']) {
    assert.equal(isCustomerChatRoute(route), false, route);
  }
});

test('identity key changes on login, logout, or customer account change without containing a token', () => {
  const userA = { id: 'customer-a', userType: 'CUSTOMER' };
  const userB = { id: 'customer-b', userType: 'CUSTOMER' };
  assert.equal(customerChatIdentity(null, null), 'guest');
  assert.equal(customerChatIdentity('synthetic-token-a', userA), 'customer:customer-a');
  assert.equal(customerChatIdentity('synthetic-token-b', userA), 'customer:customer-a');
  assert.equal(customerChatIdentity('synthetic-token', userB), 'customer:customer-b');
  assert.equal(customerChatIdentity(null, userA), 'guest');
  assert.equal(customerChatIdentity('synthetic-token', { id: 'staff', userType: 'STAFF' }), 'guest');
  assert.equal(customerChatIdentity('synthetic-token-a', userA).includes('synthetic-token'), false);
});

test('question validation accepts valid text and rejects empty and oversized questions', () => {
  assert.equal(MAX_QUESTION_LENGTH, 1000);
  assert.equal(validateChatQuestion('How can I book a pod?'), '');
  assert.match(validateChatQuestion('  '), /Write a question/);
  assert.match(validateChatQuestion('q'.repeat(1001)), /1000 characters/);
});

test('welcome copy uses the Admin-configured value and transient message data', () => {
  const welcome = createWelcomeMessage({ welcomeMessage: 'Synthetic welcome.' }, 1234);
  assert.equal(welcome.text, 'Synthetic welcome.');
  assert.equal(welcome.timestamp, 1234);
});

test('branding uses the saved settings and provides compatible defaults for older responses', () => {
  assert.deepEqual(getChatbotBranding({ displayName: 'FitPod Help', launcherText: 'Need help?', subtitle: 'Friendly support' }),
    { displayName: 'FitPod Help', launcherText: 'Need help?', subtitle: 'Friendly support' });
  assert.deepEqual(getChatbotBranding({}), { displayName: 'FitPod Assistant', launcherText: 'Ask FitPod', subtitle: 'Your Virtual Assistant' });
});

test('chat launcher defaults bottom-right, clamps to the viewport, and snaps to the nearest edge', () => {
  const bounds = { width: 400, height: 800, buttonWidth: 150, buttonHeight: 54, gap: 16,
    insets: { top: 4, right: 8, bottom: 8, left: 4 } };
  assert.deepEqual(defaultChatbotLauncherPosition(bounds), { x: 234, y: 730 });
  assert.deepEqual(clampChatbotLauncherPosition({ x: 900, y: -100 }, bounds), { x: 234, y: 16 });
  assert.deepEqual(snapChatbotLauncherToEdge({ x: 44, y: 200 }, bounds), { x: 16, y: 200 });
  assert.deepEqual(snapChatbotLauncherToEdge({ x: 220, y: 260 }, bounds), { x: 234, y: 260 });
});

test('chat launcher distinguishes taps from drags, restores safe preferences, and adapts to resize and branding size', () => {
  const bounds = { width: 400, height: 800, buttonWidth: 150, buttonHeight: 54, gap: 16, insets: {} };
  assert.equal(CHATBOT_LAUNCHER_POSITION_KEY, 'fitpod_chatbot_launcher_position_v1');
  assert.equal(hasChatbotLauncherDragExceededThreshold(2, 4), false);
  assert.equal(hasChatbotLauncherDragExceededThreshold(6, 0), true);
  assert.deepEqual(parseChatbotLauncherPositionPreference('{"x":100,"y":120}', bounds), { x: 100, y: 120 });
  assert.equal(parseChatbotLauncherPositionPreference('not-json', bounds), null);
  assert.equal(parseChatbotLauncherPositionPreference('{"x":"100","y":120}', bounds), null);
  const narrow = { ...bounds, width: 260, height: 420, buttonWidth: 210, buttonHeight: 54 };
  assert.deepEqual(parseChatbotLauncherPositionPreference('{"x":360,"y":760}', narrow), { x: 34, y: 350 });
  assert.deepEqual(clampChatbotLauncherPosition({ x: 200, y: 700 }, { ...bounds, buttonWidth: 250 }),
    { x: 134, y: 700 });
});

test('chat launcher avoids the existing floating Wallet button', () => {
  const bounds = { width: 400, height: 800, buttonWidth: 150, buttonHeight: 54, gap: 16, insets: {} };
  const result = avoidChatbotLauncherOverlap({ x: 234, y: 730 }, bounds,
    { left: 240, top: 720, right: 288, bottom: 768 });
  assert.equal(result.x < 240 || result.x >= 300 || result.y + bounds.buttonHeight <= 708 || result.y >= 780, true);
});

test('web launcher uses pointer drag suppression, position-only storage, and launcher-relative panel placement', () => {
  const source = readFileSync(new URL('../src/customer/features/chatbot/views/components/CustomerChatbot.jsx', import.meta.url), 'utf8');
  assert.match(source, /onPointerDown=\{handlePointerDown\}/);
  assert.match(source, /onPointerMove=\{handlePointerMove\}/);
  assert.match(source, /suppressClick\.current/);
  assert.match(source, /localStorage\.setItem\(CHATBOT_LAUNCHER_POSITION_KEY, JSON\.stringify\(next\)\)/);
  assert.match(source, /trigger\.right - chat\.width/);
  assert.match(source, /Open my wallet/);
});

test('customer API uses the real settings and messages contracts with bounded user history', async () => {
  const calls = [];
  const client = {
    get: async (path, config) => { calls.push({ method: 'GET', path, config }); return { status: 200, data: { success: true, data: { enabled: true, welcomeMessage: 'Synthetic welcome', suggestedQuestions: ['Synthetic question'] } } }; },
    post: async (path, body, config) => { calls.push({ method: 'POST', path, body, config }); return { status: 200, data: { success: true, data: { answer: 'Synthetic answer.', outcome: 'answered' } } }; },
  };
  const api = createCustomerChatbotApi(client);
  const settings = await api.getSettings();
  assert.equal(settings.enabled, true);
  const result = await api.sendMessage({ question: 'Synthetic question?', history: [{ role: 'user', content: 'Earlier synthetic question.' }], ageSessionId: 'temporary-session' });
  assert.equal(result.answer, 'Synthetic answer.');
  assert.equal(calls[0].path, '/chatbot/settings');
  assert.equal(calls[1].path, '/chatbot/messages');
  assert.equal(calls[1].body.history.length, 1);
  assert.equal(calls[1].body.ageSessionId, 'temporary-session');
  assert.equal(calls[1].config.timeout, 12000);
});

test('customer age confirmation API creates, confirms, and revokes a temporary session', async () => {
  const calls = [];
  const client = {
    async post(...args) {
      calls.push(['post', ...args]);
      const data = args[0].endsWith('/sessions') ? { sessionId: 'temporary-session' }
        : { confirmed: true, expiresAt: new Date(Date.now() + 60_000).toISOString() };
      return { status: 200, data: { success: true, data } };
    },
    async delete(...args) { calls.push(['delete', ...args]); return { status: 200, data: { success: true, data: { revoked: true } } }; },
  };
  const api = createCustomerChatbotApi(client);
  const session = await api.startAgeSession();
  const confirmation = await api.confirmAgeSession({ sessionId: session.sessionId });
  await api.revokeAgeSession(session.sessionId);
  assert.deepEqual(calls.map(([method, path]) => [method, path]), [
    ['post', '/chatbot/age-confirmation/sessions'],
    ['post', '/chatbot/age-confirmation/sessions/temporary-session/confirm'],
    ['delete', '/chatbot/age-confirmation/sessions/temporary-session'],
  ]);
  assert.equal(confirmation.confirmed, true);
});

test('customer API maps authentication, rate limit, timeout and unavailable errors without fabricated answers', async () => {
  for (const [status, kind] of [[401, 'authentication'], [429, 'limited'], [504, 'timeout'], [503, 'unavailable']]) {
    const api = createCustomerChatbotApi({ get: async () => ({}), post: async () => { throw { response: { status } }; } });
    await assert.rejects(api.sendMessage({ question: 'Synthetic question?', history: [] }), (error) => error.kind === kind && typeof error.message === 'string');
  }
});

test('customer Web chatbot explains AI processing and warns against sharing sensitive information', () => {
  const source = readFileSync(new URL('../src/customer/features/chatbot/views/components/CustomerChatbot.jsx', import.meta.url), 'utf8');
  assert.match(source, /uses AI to answer general questions using approved information/);
  assert.match(source, /external AI provider/);
  assert.match(source, /passwords, payment details, booking identifiers, or personal information/);
});

test('customer Web chatbot blocks chat controls behind an unchecked age confirmation gate', () => {
  const source = readFileSync(new URL('../src/customer/features/chatbot/views/components/CustomerChatbot.jsx', import.meta.url), 'utf8');
  assert.match(source, /Age Confirmation/);
  assert.match(source, /You must be 18 years of age or older/);
  assert.match(source, /I confirm that I am 18 years of age or older/);
  assert.match(source, /disabled=\{!checked \|\| loading\}/);
  assert.match(source, /!model\.ageConfirmed \?/);
  assert.match(source, /model\.clearAgeConfirmation\(\); setIsOpen\(false\)/);
});
