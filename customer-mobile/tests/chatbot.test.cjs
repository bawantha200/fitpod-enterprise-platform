const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const sourceRoot = path.resolve(__dirname, '../src');

function load(relativePath, dependencies = {}) {
  const filename = path.join(sourceRoot, relativePath);
  let source = fs.readFileSync(filename, 'utf8');
  const exported = [];
  source = source.replace(/^import\s+(\w+)\s+from\s+['"]([^'"]+)['"];?\s*$/gm,
    (_match, name, request) => `const ${name} = requireModule(${JSON.stringify(request)}).default ?? requireModule(${JSON.stringify(request)});`);
  source = source.replace(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm,
    (_match, names, request) => `const { ${names.trim()} } = requireModule(${JSON.stringify(request)});`);
  source = source.replace(/^export\s+(const|function|class)\s+(\w+)/gm, (_match, kind, name) => {
    exported.push(name);
    return `${kind} ${name}`;
  });
  source = source.replace(/^export\s+default\s+([^;]+);?\s*$/gm, (_match, expression) => `module.exports.default = ${expression};`);
  if (exported.length) source += `\nObject.assign(module.exports, { ${exported.join(', ')} });`;
  const result = { exports: {} };
  const requireModule = (request) => {
    assert.ok(Object.hasOwn(dependencies, request), `Unmapped mobile import: ${request}`);
    return dependencies[request];
  };
  new Function('requireModule', 'module', 'exports', source)(requireModule, result, result.exports);
  return result.exports;
}

const model = load('features/chatbot/models/chatbotModel.js');

test('chat settings map dynamic branding and retain backward-compatible branding defaults', () => {
  const settings = model.mapPublicSettings({
    enabled: true,
    displayName: 'FitPod Help',
    launcherText: 'Need a hand?',
    subtitle: 'Customer support',
    welcomeMessage: 'Hello.',
    suggestedQuestions: ['How can I book?'],
    supportContact: { email: 'help@example.test' },
  });
  assert.equal(settings.displayName, 'FitPod Help');
  assert.equal(settings.launcherText, 'Need a hand?');
  assert.equal(settings.subtitle, 'Customer support');
  assert.equal(settings.welcomeMessage, 'Hello.');
  assert.deepEqual(settings.suggestedQuestions, ['How can I book?']);
  assert.deepEqual(model.mapPublicSettings({ enabled: false }).displayName, model.DEFAULT_BRANDING.displayName);
  assert.equal(model.mapPublicSettings({ enabled: false }).launcherText, model.DEFAULT_BRANDING.launcherText);
  assert.equal(model.mapPublicSettings({ enabled: false }).subtitle, model.DEFAULT_BRANDING.subtitle);
});

test('malformed chatbot settings fail closed and never expose a launcher-ready model', () => {
  for (const value of [null, {}, { enabled: 'true' }, { enabled: true, suggestedQuestions: ['x'.repeat(161)] },
    { enabled: true, supportContact: [] }]) {
    assert.throws(() => model.mapPublicSettings(value), /settings are unavailable/);
  }
  const settings = model.mapPublicSettings({ enabled: true, displayName: '<script>', launcherText: '  ', subtitle: 'Virtual help' });
  assert.equal(settings.displayName, model.DEFAULT_BRANDING.displayName);
  assert.equal(settings.launcherText, model.DEFAULT_BRANDING.launcherText);
});

test('chatbot identity exists only for authenticated customers and changes with customer identity', () => {
  assert.equal(model.getAuthenticatedChatbotIdentity('checking', { id: 'customer-a' }), null);
  assert.equal(model.getAuthenticatedChatbotIdentity('anonymous', null), null);
  assert.equal(model.getAuthenticatedChatbotIdentity('unavailable', { id: 'customer-a' }), null);
  assert.equal(model.getAuthenticatedChatbotIdentity('authenticated', null), null);
  assert.equal(model.getAuthenticatedChatbotIdentity('authenticated', { id: 'customer-a', userType: 'STAFF' }), null);
  assert.equal(model.getAuthenticatedChatbotIdentity('authenticated', { id: 'customer-a', userType: 'CUSTOMER' }), 'customer:customer-a');
  assert.notEqual(
    model.getAuthenticatedChatbotIdentity('authenticated', { id: 'customer-a', userType: 'CUSTOMER' }),
    model.getAuthenticatedChatbotIdentity('authenticated', { id: 'customer-b', userType: 'CUSTOMER' }),
  );
});

test('question validation enforces empty, control-character and 1000-character limits', () => {
  assert.match(model.validateQuestion('  '), /Write a question/);
  assert.match(model.validateQuestion('x'.repeat(1001)), /1000/);
  assert.match(model.validateQuestion('hello\u0000'), /unsupported characters/);
  assert.equal(model.validateQuestion('x'.repeat(1000)), '');
});

test('history contains only the newest four prior user messages with the API bounds', () => {
  const messages = [
    { role: 'assistant', text: 'Ignore me' },
    ...Array.from({ length: 6 }, (_, index) => ({ role: 'user', text: `${index}-${'x'.repeat(600)}` })),
  ];
  const history = model.buildPriorUserHistory(messages);
  assert.equal(history.length, 4);
  assert.ok(history.every((entry) => entry.role === 'user' && entry.content.length <= 500));
  assert.ok(history.reduce((total, entry) => total + entry.content.length, 0) <= 2000);
  assert.equal(history[0].content.startsWith('2-'), true);
  assert.equal(history[3].content.startsWith('5-'), true);
});

test('chat API uses the shared envelope and explicitly separates guest from customer authentication', async () => {
  const calls = [];
  const client = {
    async get(...args) { calls.push(['get', ...args]); return { data: { success: true, data: { enabled: true, displayName: 'FitPod Help' } } }; },
  async post(...args) { calls.push(['post', ...args]); return { data: { success: true, data: { answer: 'Approved answer.', outcome: 'answered' } } }; },
    async delete(...args) { calls.push(['delete', ...args]); return { data: { success: true, data: { revoked: true } } }; },
  };
  const api = load('features/chatbot/services/chatbotApi.js', {
    '../../../services/api/apiClient': {},
    '../models/chatbotModel': model,
  });
  const service = api.createChatbotApi(client);
  const settings = await service.getSettings({ authenticated: false });
  assert.equal(settings.displayName, 'FitPod Help');
  assert.equal(calls[0][1], '/chatbot/settings');
  assert.equal(calls[0][2].skipAuth, true);
  await service.getSettings({ authenticated: true });
  assert.equal(calls[1][2].skipAuth, false);
  assert.match(calls[1][2].sessionRequiredMessage, /sign in/);
  const result = await service.sendMessage({ question: 'A question?', history: [{ role: 'user', content: 'Earlier' }],
    ageSessionId: 'session-id', authenticated: true });
  assert.deepEqual(result, { answer: 'Approved answer.', outcome: 'answered' });
  assert.equal(calls[2][1], '/chatbot/messages');
  assert.deepEqual(calls[2][2], { question: 'A question?', history: [{ role: 'user', content: 'Earlier' }], ageSessionId: 'session-id' });
  assert.equal(calls[2][3].skipAuth, false);
});

test('chat API accepts every documented backend answer outcome and rejects malformed contracts', async () => {
  const documentedOutcomes = ['answered', 'fallback', 'safe_fallback', 'sign_in_required', 'wallet_unavailable',
    'unsupported_or_ambiguous_intent', 'insufficient_knowledge', 'conflicting_knowledge',
    'external_knowledge_not_authorized', 'provider_unavailable'];
  let data = { answer: 'Safe backend answer.', outcome: 'answered' };
  const service = load('features/chatbot/services/chatbotApi.js', {
    '../../../services/api/apiClient': {}, '../models/chatbotModel': model,
  }).createChatbotApi({ post: async () => ({ data: { success: true, data } }) });
  for (const outcome of documentedOutcomes) {
    data = { answer: `Backend answer for ${outcome}.`, outcome };
    assert.deepEqual(await service.sendMessage({ question: 'Synthetic question?', history: [],
      ageSessionId: 'temporary-session', authenticated: true }), data);
  }
  for (const malformed of [
    { answer: '', outcome: 'fallback' }, { answer: 'Valid text.', outcome: 'unknown-outcome' },
    { answer: 42, outcome: 'answered' }, null,
  ]) {
    data = malformed;
    await assert.rejects(service.sendMessage({ question: 'Synthetic question?', history: [],
      ageSessionId: 'temporary-session', authenticated: true }), (error) => error.kind === 'response');
  }
});

test('age confirmation API creates, confirms, sends, and revokes a temporary authenticated session', async () => {
  const calls = [];
  const client = {
    async post(...args) {
      calls.push(['post', ...args]);
      const data = args[0].endsWith('/sessions') ? { sessionId: 'temporary-session' }
        : args[0].endsWith('/confirm') ? { confirmed: true, expiresAt: new Date(Date.now() + 60_000).toISOString() }
          : { answer: 'Allowed.', outcome: 'answered' };
      return { data: { success: true, data } };
    },
    async delete(...args) { calls.push(['delete', ...args]); return { data: { success: true, data: { revoked: true } } }; },
  };
  const api = load('features/chatbot/services/chatbotApi.js', {
    '../../../services/api/apiClient': {}, '../models/chatbotModel': model,
  }).createChatbotApi(client);
  const session = await api.startAgeSession({ authenticated: true });
  const confirmation = await api.confirmAgeSession({ sessionId: session.sessionId, authenticated: true });
  await api.sendMessage({ question: 'Synthetic question?', history: [], ageSessionId: session.sessionId, authenticated: true });
  await api.revokeAgeSession({ sessionId: session.sessionId });
  assert.deepEqual(calls[0][2], {});
  assert.equal(calls[0][3].skipAuth, false);
  assert.deepEqual(calls[1][2], { confirmed: true });
  assert.equal(confirmation.confirmed, true);
  assert.equal(calls[2][2].ageSessionId, session.sessionId);
  assert.equal(calls[3][2].skipAuth, true);
});

test('chat API maps auth, rate-limit, timeout and unavailable failures to sanitized messages', async () => {
  const api = load('features/chatbot/services/chatbotApi.js', {
    '../../../services/api/apiClient': {},
    '../models/chatbotModel': model,
  });
  for (const [status, kind] of [[401, 'authentication'], [429, 'limited'], [504, 'timeout'], [503, 'unavailable']]) {
    const service = api.createChatbotApi({ get: async () => { throw { response: { status, data: { message: 'raw-secret-marker' } } }; } });
    await assert.rejects(service.getSettings(), (error) => error.kind === kind && !error.message.includes('raw-secret-marker'));
  }
});

test('shared API interceptor omits stale credentials for explicit guest requests', async () => {
  let requestInterceptor;
  let token = 'stored-customer-token';
  const client = load('services/api/apiClient.js', {
    '../../config/api': { API_BASE_URL: 'https://mobile.example.test/api' },
    '../authSessionService': { getStoredAuthToken: async () => token },
    axios: { create: () => ({ interceptors: { request: { use: (callback) => { requestInterceptor = callback; } } } }) },
  }).default;
  assert.ok(client);
  const guestConfig = { headers: { Authorization: 'Bearer stale-token' }, skipAuth: true, sessionRequiredMessage: 'unused' };
  await requestInterceptor(guestConfig);
  assert.equal(guestConfig.headers.Authorization, undefined);
  assert.equal(guestConfig.skipAuth, undefined);
  assert.equal(guestConfig.sessionRequiredMessage, undefined);
  token = null;
  await assert.rejects(requestInterceptor({ headers: {}, sessionRequiredMessage: 'Sign in again.' }), /Sign in again/);
  token = 'verified-token';
  const customerConfig = { headers: {}, sessionRequiredMessage: 'Sign in again.' };
  await requestInterceptor(customerConfig);
  assert.equal(customerConfig.headers.Authorization, 'Bearer verified-token');
});

function createHookHarness(hook) {
  const slots = [];
  let cursor = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], (next) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(callback) { cursor += 1; return callback; },
    useEffect(effect) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = effect();
    },
  };
  return {
    render: (...args) => { cursor = 0; return hook(...args, react); },
    unmount: () => slots.forEach((cleanup) => typeof cleanup === 'function' && cleanup()),
  };
}

test('chat ViewModel prevents duplicate sends, supports explicit retry and resets a new conversation', async () => {
  let finish;
  const requests = [];
  const settings = { welcomeMessage: 'Welcome.' };
  let activeReact;
  const hook = load('features/chatbot/viewmodels/useChatbotViewModel.js', {
    react: {
      useState: (...args) => activeReact.useState(...args),
      useRef: (...args) => activeReact.useRef(...args),
      useEffect: (...args) => activeReact.useEffect(...args),
      useCallback: (...args) => activeReact.useCallback(...args),
    },
    '../models/chatbotModel': model,
    '../services/chatbotApi': { createChatbotApi: () => ({
      startAgeSession: async () => ({ sessionId: 'temporary-session' }),
      confirmAgeSession: async () => ({ confirmed: true, expiresAt: new Date(Date.now() + 60_000).toISOString() }),
      revokeAgeSession: async () => ({ revoked: true }),
      sendMessage: (options) => {
      requests.push(options);
      return new Promise((resolve, reject) => { finish = { resolve, reject }; });
    } }) },
  }).default;
  const harness = createHookHarness((currentSettings, authenticated, react) => {
    activeReact = react;
    return hook(currentSettings, authenticated);
  });
  const view = harness.render(settings, false);
  assert.equal(view.ageConfirmed, false);
  assert.equal(view.sendQuestion('Cannot send before confirmation?'), false);
  assert.equal(await view.confirmAge(), true);
  const confirmedView = harness.render(settings, false);
  assert.equal(confirmedView.ageConfirmed, true);
  assert.equal(confirmedView.clearAgeConfirmation !== undefined, true);
  assert.equal(confirmedView.sendQuestion('How can I get help?'), true);
  assert.equal(confirmedView.sendQuestion('Duplicate?'), false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].ageSessionId, 'temporary-session');
  assert.equal(requests[0].authenticated, false);
  finish.reject({ kind: 'timeout', message: 'Timed out safely.' });
  await new Promise(setImmediate);
  const failed = harness.render(settings, false);
  assert.equal(failed.error.kind, 'timeout');
  const retryPromise = failed.retry();
  assert.equal(requests.length, 2);
  finish.resolve({ answer: 'Use the approved support channel.', outcome: 'fallback' });
  await retryPromise;
  const answered = harness.render(settings, false);
  assert.equal(answered.messages.at(-1).text, 'Use the approved support channel.');
  assert.equal(answered.messages.at(-1).outcome, 'fallback');
  answered.resetConversation();
  assert.equal(harness.render(settings, false).messages.length, 1);
  harness.unmount();
});

test('Mobile Close resets the chat, Minimize only dismisses the keyboard and hides the panel', () => {
  const panel = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/views/ChatbotPanel.js'), 'utf8');
  assert.match(panel, /accessibilityLabel="Minimize chat" onPress=\{minimize\}/);
  assert.match(panel, /accessibilityLabel="Close chat" onPress=\{close\}/);
  assert.match(panel, /const minimize = \(\) => \{\s*Keyboard.dismiss\(\);\s*onClose\(\);\s*\}/);
  assert.match(panel, /const close = \(\) => \{\s*model.resetConversation\(\);\s*minimize\(\);/);
});

for (const action of ['unmount', 'reset']) test(action + ' ignores an asynchronous response from an old session', async () => {
  let resolveResponse;
  let activeReact;
  const hook = load('features/chatbot/viewmodels/useChatbotViewModel.js', {
    react: {
      useState: (...args) => activeReact.useState(...args),
      useRef: (...args) => activeReact.useRef(...args),
      useEffect: (...args) => activeReact.useEffect(...args),
      useCallback: (...args) => activeReact.useCallback(...args),
    },
    '../models/chatbotModel': model,
    '../services/chatbotApi': { createChatbotApi: () => ({
      startAgeSession: async () => ({ sessionId: 'temporary-session' }),
      confirmAgeSession: async () => ({ confirmed: true, expiresAt: new Date(Date.now() + 60_000).toISOString() }),
      revokeAgeSession: async () => ({ revoked: true }),
      sendMessage: () => new Promise((resolve) => { resolveResponse = resolve; }),
    }) },
  }).default;
  const harness = createHookHarness((settings, authenticated, react) => {
    activeReact = react;
    return hook(settings, authenticated);
  });
  const view = harness.render({ welcomeMessage: 'Welcome.' }, true);
  await view.confirmAge();
  harness.render({ welcomeMessage: 'Welcome.' }, true).sendQuestion('Private customer question');
  if (action === 'unmount') harness.unmount();
  else harness.render({ welcomeMessage: 'Welcome.' }, true).resetConversation();
  resolveResponse({ answer: 'Old session answer', outcome: 'answered' });
  await new Promise(setImmediate);
  assert.equal(harness.render({ welcomeMessage: 'Welcome.' }, true).messages.some((message) => message.text === 'Old session answer'), false);
  if (action === 'reset') {
    const fresh = harness.render({ welcomeMessage: 'Welcome.' }, true);
    assert.equal(fresh.messages.length, 1);
    assert.equal(fresh.messages[0].text, 'Welcome.');
    assert.equal(fresh.isLoading, false);
    assert.equal(fresh.retry(), false);
    assert.equal(fresh.ageConfirmed, true);
    harness.unmount();
  }
});

test('mobile root mounts one global chatbot host and chatbot feature adds no persistent message storage', () => {
  const root = path.resolve(__dirname, '..');
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  assert.equal((app.match(/<CustomerChatbotHost\s*\/>/g) || []).length, 1);
  const host = fs.readFileSync(path.join(root, 'src/features/chatbot/views/CustomerChatbotHost.js'), 'utf8');
  assert.match(host, /settings\.enabled \? 'ready' : 'disabled'/);
  assert.match(host, /!authenticated \|\| !identity \|\| settingsState\.identity !== identity/);
  assert.match(host, /settingsState\.status !== 'ready'/);
  assert.doesNotMatch(host, /status === 'anonymous' \? 'guest'/);
  assert.match(host, /key=\{identity\}/);
  assert.match(host, /PanResponder\.create/);
  assert.match(host, /CHATBOT_LAUNCHER_POSITION_KEY/);
  assert.match(host, /AsyncStorage\.getItem\(CHATBOT_LAUNCHER_POSITION_KEY\)/);
  assert.match(host, /AsyncStorage\.setItem\(CHATBOT_LAUNCHER_POSITION_KEY/);
  const featureRoot = path.join(root, 'src/features/chatbot');
  const files = [];
  const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(target); else if (/\.[cm]?js$/.test(entry.name)) files.push(target);
  });
  walk(featureRoot);
  const source = files.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  const panel = fs.readFileSync(path.join(featureRoot, 'views/ChatbotPanel.js'), 'utf8');
  const viewModel = fs.readFileSync(path.join(featureRoot, 'viewmodels/useChatbotViewModel.js'), 'utf8');
  assert.doesNotMatch(`${panel}\n${viewModel}`, /AsyncStorage|SecureStore|localStorage|sessionStorage/);
  assert.doesNotMatch(source, /(?:conversation|transcript)[^\n]*(?:AsyncStorage|SecureStore|localStorage|sessionStorage)/i);
});

test('mobile launcher position clamps to safe areas and bottom navigation, snaps, and rejects invalid preferences', () => {
  const bounds = { width: 390, height: 844, buttonWidth: 170, buttonHeight: 54,
    insets: { top: 44, right: 0, bottom: 34, left: 0 } };
  assert.deepEqual(model.defaultChatbotLauncherPosition(bounds), { x: 208, y: 680 });
  assert.deepEqual(model.clampChatbotLauncherPosition({ x: 999, y: 999 }, bounds), { x: 208, y: 680 });
  assert.deepEqual(model.snapChatbotLauncherToEdge({ x: 12, y: 100 }, bounds), { x: 12, y: 100 });
  assert.deepEqual(model.snapChatbotLauncherToEdge({ x: 180, y: 120 }, bounds), { x: 208, y: 120 });
  assert.equal(model.hasChatbotLauncherDragExceededThreshold(3, 3), false);
  assert.equal(model.hasChatbotLauncherDragExceededThreshold(6, 0), true);
  assert.equal(model.parseChatbotLauncherPositionPreference('invalid', bounds), null);
  assert.deepEqual(model.parseChatbotLauncherPositionPreference('{"x":999,"y":999}', bounds), { x: 208, y: 680 });
  const rotated = { ...bounds, width: 320, height: 600, buttonWidth: 230 };
  assert.deepEqual(model.parseChatbotLauncherPositionPreference('{"x":300,"y":500}', rotated), { x: 78, y: 436 });
});

test('mobile PanResponder capture separates a tap from drag, moves during gesture, snaps and persists on release', () => {
  const bounds = { width: 390, height: 844, buttonWidth: 170, buttonHeight: 54,
    insets: { top: 44, right: 0, bottom: 34, left: 0 } };
  let position = { x: 208, y: 680 };
  const persisted = [];
  let suppressedPresses = 0;
  const config = model.createChatbotLauncherResponderConfig({ getPosition: () => position,
    getBounds: () => bounds, setPosition: (next) => { position = next; },
    persistPosition: (next) => persisted.push(next), suppressPress: () => { suppressedPresses += 1; } });

  assert.equal(config.onStartShouldSetPanResponderCapture(), false);
  assert.equal(config.onMoveShouldSetPanResponderCapture({}, { dx: 3, dy: 3 }), false);
  assert.equal(config.onMoveShouldSetPanResponderCapture({}, { dx: 6, dy: 0 }), true);
  assert.equal(config.onMoveShouldSetPanResponder({}, { dx: 8, dy: 0 }), true);
  config.onPanResponderGrant({}, { dx: 6, dy: 0 });
  config.onPanResponderMove({}, { dx: -120, dy: -90 });
  assert.deepEqual(position, { x: 88, y: 590 });
  assert.equal(persisted.length, 0);
  config.onPanResponderRelease({}, { dx: -120, dy: -90 });
  assert.deepEqual(position, { x: 12, y: 590 });
  assert.deepEqual(persisted, [position]);
  assert.equal(suppressedPresses, 1);

  const beforeTap = position;
  const tapConfig = model.createChatbotLauncherResponderConfig({ getPosition: () => position,
    getBounds: () => bounds, setPosition: (next) => { position = next; },
    persistPosition: (next) => persisted.push(next), suppressPress: () => { suppressedPresses += 1; } });
  assert.equal(tapConfig.onMoveShouldSetPanResponderCapture({}, { dx: 2, dy: 2 }), false);
  assert.deepEqual(position, beforeTap);
  assert.equal(persisted.length, 1);
});

test('mobile gesture cancellation finalizes a moved launcher without opening the chatbot', () => {
  const bounds = { width: 390, height: 844, buttonWidth: 170, buttonHeight: 54, insets: {} };
  let position = { x: 208, y: 680 };
  const persisted = [];
  let suppressed = 0;
  const config = model.createChatbotLauncherResponderConfig({ getPosition: () => position, getBounds: () => bounds,
    setPosition: (next) => { position = next; }, persistPosition: (next) => persisted.push(next),
    suppressPress: () => { suppressed += 1; } });
  config.onPanResponderGrant({}, { dx: 0, dy: 0 });
  config.onPanResponderMove({}, { dx: 20, dy: 40 });
  config.onPanResponderTerminate({}, { dx: 20, dy: 40 });
  assert.deepEqual(position, { x: 208, y: 714 });
  assert.deepEqual(persisted, [position]);
  assert.equal(suppressed, 1);
});

test('mobile responder is attached to the launcher wrapper in capture phase while the child keeps tap-to-open', () => {
  const host = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/views/CustomerChatbotHost.js'), 'utf8');
  const modelSource = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/models/chatbotModel.js'), 'utf8');
  assert.match(host, /PanResponder\.create\(createChatbotLauncherResponderConfig/);
  assert.match(host, /<View \{\.\.\.panResponderRef\.current\.panHandlers\}/);
  assert.match(host, /<TouchableOpacity[\s\S]*?onPress=\{openChat\}/);
  assert.match(host, /pointerEvents="box-none"/);
  assert.match(modelSource, /onMoveShouldSetPanResponderCapture:\s*shouldCaptureMove/);
  assert.match(modelSource, /onPanResponderTerminate:\s*\(_event, gesture\) => finish\(gesture\)/);
});

test('mobile chatbot displays an AI processing and sensitive information privacy notice', () => {
  const panel = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/views/ChatbotPanel.js'), 'utf8');
  assert.match(panel, /uses AI to answer general questions using approved information/);
  assert.match(panel, /external AI provider/);
  assert.match(panel, /passwords, payment details, booking identifiers, or personal information/);
  assert.match(panel, /\{PRIVACY_NOTICE\}/);
});

test('mobile chatbot displays the age gate before chat controls and preserves authenticated-only hosting', () => {
  const panel = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/views/ChatbotPanel.js'), 'utf8');
  const host = fs.readFileSync(path.join(sourceRoot, 'features/chatbot/views/CustomerChatbotHost.js'), 'utf8');
  assert.match(panel, /Age Confirmation/);
  assert.match(panel, /You must be 18 years of age or older/);
  assert.match(panel, /I confirm that I am 18 years of age or older/);
  assert.match(panel, /disabled=\{!checked \|\| loading\}/);
  assert.match(panel, /!model\.ageConfirmed \? <AgeConfirmation/);
  assert.match(host, /!authenticated \|\| !identity/);
});
