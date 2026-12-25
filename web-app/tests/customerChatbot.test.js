import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_QUESTION_LENGTH,
  createWelcomeMessage,
  getChatbotBranding,
  customerChatIdentity,
  isCustomerChatRoute,
  validateChatQuestion,
} from '../src/customer/features/chatbot/models/chatbotModel.js';
import { createCustomerChatbotApi } from '../src/customer/features/chatbot/services/chatbotApi.js';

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

test('customer API uses the real settings and messages contracts with bounded user history', async () => {
  const calls = [];
  const client = {
    get: async (path, config) => { calls.push({ method: 'GET', path, config }); return { status: 200, data: { success: true, data: { enabled: true, welcomeMessage: 'Synthetic welcome', suggestedQuestions: ['Synthetic question'] } } }; },
    post: async (path, body, config) => { calls.push({ method: 'POST', path, body, config }); return { status: 200, data: { success: true, data: { answer: 'Synthetic answer.', outcome: 'answered' } } }; },
  };
  const api = createCustomerChatbotApi(client);
  const settings = await api.getSettings();
  assert.equal(settings.enabled, true);
  const result = await api.sendMessage({ question: 'Synthetic question?', history: [{ role: 'user', content: 'Earlier synthetic question.' }] });
  assert.equal(result.answer, 'Synthetic answer.');
  assert.equal(calls[0].path, '/chatbot/settings');
  assert.equal(calls[1].path, '/chatbot/messages');
  assert.equal(calls[1].body.history.length, 1);
  assert.equal(calls[1].config.timeout, 12000);
});

test('customer API maps authentication, rate limit, timeout and unavailable errors without fabricated answers', async () => {
  for (const [status, kind] of [[401, 'authentication'], [429, 'limited'], [504, 'timeout'], [503, 'unavailable']]) {
    const api = createCustomerChatbotApi({ get: async () => ({}), post: async () => { throw { response: { status } }; } });
    await assert.rejects(api.sendMessage({ question: 'Synthetic question?', history: [] }), (error) => error.kind === kind && typeof error.message === 'string');
  }
});
