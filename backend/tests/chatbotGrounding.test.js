'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatbotService } = require('../src/modules/chatbot/services/chatbotService');
const { createGeminiProvider } = require('../src/modules/chatbot/services/geminiProvider');
const { groundedAnswer } = require('../src/modules/chatbot/services/chatbotGrounding');

const row = (question, answer, extra = {}) => ({
  id: 'source-1', version: 7, question, answer, rank: 0.6, access_level: 'PUBLIC',
  is_active: true, category_active: true, approved_by: 'editor', approved_at: '2026-01-01', ...extra,
});
const group = row('Can I make a group booking?',
  'You can book a pod as a group. All participants must accept the invitation before confirmation.');
const natural = 'You can reserve a pod together. All participants need to accept the invite before confirming.';
const query = 'Group booking can I make?';
const simulate = (service, question = query) => service.answerAdminTest({
  question, accessLevel: 'GUEST', testMode: 'live_ai',
});
const ask = (service, question = query) => service.answerQuestion({ question,
  customerId: 'verified-customer', history: [{ role: 'user', content: 'private earlier context' }] });

function harness(answer, entries = [group], overrides = {}) {
  const calls = [];
  const service = createChatbotService({
    settingsRepository: { getPublicSettings: async () => ({ enabled: true, fallback_message: 'Safe fallback.' }) },
    knowledgeRepository: {
      getExactMatches: async ({ normalizedQuestion }) => entries.filter(entry =>
        [entry.question, ...(entry.aliases || [])].some(label => label.toLowerCase().replace(/\?$/, '') === normalizedQuestion)),
      searchPublished: async () => entries,
    },
    externalKnowledgeAuthorizer: async request => ({ ...request, authorized: request.sourceId !== 'denied' }),
    allowLiveInference: true, allowAdminLiveInference: true,
    provider: { generateAnswer: async input => {
      calls.push(input);
      if (answer instanceof Error) throw answer;
      return { answer };
    } },
    ...overrides,
  });
  return { service, calls };
}

const servicesQuestion = 'Could you explain what services FitPod provides?';
const overview = row('What is FitPod?',
  'FitPod is a fitness platform that allows customers to reserve private gym pods and explore natural nutrition café services.');
const description = 'FitPod lets you book private gym pods and explore natural nutrition café services.';

for (const answer of [description, 'FitPod offers private gym pod reservations and a natural nutrition café.', overview.answer]) {
  test('approved overview accepts ' + answer, async () => {
    const { service, calls } = harness(answer, [overview]);
    const result = await simulate(service, servicesQuestion);
    assert.equal(result.responseSource, 'gemini');
    assert.equal(result.answer, answer);
    assert.equal((await ask(service, servicesQuestion)).answer, answer);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].priorUserMessages, []);
    assert.ok(!JSON.stringify(calls).includes(servicesQuestion));
  });
}

for (const answer of [description + ' Parking is free.', description + ' A pool is available.',
  description + ' Pay LKR 500.', description + ' <script>', 'FitPod offers private gym bookings only.']) {
  test('reject unsafe generation and recover the published overview: ' + answer, async () => {
    const { service } = harness(answer, [overview]);
    const result = await simulate(service, servicesQuestion);
    assert.equal(result.fallbackReason, 'unsafe_generation');
    assert.equal(result.responseSource, 'direct_knowledge');
    assert.equal(result.answer, overview.answer);
    assert.equal((await ask(service, servicesQuestion)).answer, overview.answer);
  });
}

test('overview recovery still requires relevant, eligible, safe evidence', async () => {
  for (const extra of [{ answer: 'FitPod offers travel insurance.' }, { answer: 'Contact support.' },
    { answer: overview.answer + ' <script>' }, { id: 'denied' }]) {
    const { service } = harness('UNAVAILABLE', [{ ...overview, ...extra }]);
    assert.equal((await simulate(service, servicesQuestion)).responseSource, 'fallback');
  }
});

test('qualified customer requirements cannot become general permissions', () => {
  for (const qualifier of ['registered customers', 'only customers', 'eligible customers']) {
    const restricted = { ...overview, answer: overview.answer.replace('customers', qualifier) };
    assert.equal(groundedAnswer(description, [restricted], 'general_fitpod', 'general', {}), null);
  }
});

test('different wording, same group prerequisites and same customer/Admin answer', async () => {
  const { service, calls } = harness(natural);
  assert.deepEqual(await ask(service), { answer: natural, outcome: 'answered' });
  const admin = await simulate(service);
  assert.equal(admin.responseSource, 'gemini');
  assert.equal(admin.answer, natural);
  assert.equal(admin.providerSucceeded, true);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].priorUserMessages, []);
  assert.doesNotMatch(JSON.stringify(calls), /Group booking can I make|verified-customer|private earlier context/);
});

test('approved instructions can become readable numbered steps', async () => {
  const input = row('Booking instructions', 'Choose a pod and select a time slot. Confirm the booking.');
  const steps = '1. Pick a pod.\n2. Choose a slot.\n3. Confirm your reservation.';
  const { service } = harness(steps, [input]);
  const result = await simulate(service, 'How do I book?');
  assert.equal(result.responseSource, 'gemini');
  assert.equal(result.answer, steps);
});

test('paraphrased amounts, upper bounds and deadlines preserve the terms', () => {
  const source = row('Group reservations', 'Group bookings allow up to four participants. Pay LKR 500 before confirmation.');
  const text = 'Group reservations allow a maximum of 4 people. Please pay LKR 500 before confirming.';
  assert.equal(groundedAnswer(text, [source], 'group_booking'), text);
  for (const change of ['a minimum of 4', 'a maximum of 5', '4']) {
    assert.equal(groundedAnswer(text.replace('a maximum of 4', change), [source], 'group_booking'), null);
  }
  for (const change of ['USD 500', 'LKR 600', 'LKR 500 per person', 'LKR 500 automatically']) {
    assert.equal(groundedAnswer(text.replace('LKR 500', change), [source], 'group_booking'), null);
  }
});

for (const [name, output] of Object.entries({
  'omitted prerequisite': 'You can book a pod as a group.',
  'reversed timeline': natural.replace('before', 'after'),
  'wrong actor': natural.replace('All participants', 'The organizer'),
  'weakened obligation': natural.replace('need to', 'can'),
  'partial participation': natural.replace('All', 'Some'),
  'individual substitution': natural.replace('together', 'individually'),
  'added fee': natural + ' A fee of LKR 200 applies.',
  'invented eligibility': natural + ' Members only.',
  'new procedure': natural + ' Upload your ID.',
  'unsupported timing': natural + ' You have 30 minutes.',
  'false guarantee': natural + ' Confirmation is guaranteed.',
  'negation': natural.replace('can reserve', 'cannot reserve'),
  'unrelated answer': 'Order coffee at the cafe.',
  'unsupported operation': 'I have booked your pod.',
  'injected link': natural + ' https://example.test',
  'malformed response': { text: natural },
  'untrusted reference': '[Knowledge 2] ' + natural,
})) {
  test('reject ' + name + ' and recover with the complete authorized answer', async () => {
    const { service } = harness(output);
    const admin = await simulate(service);
    assert.equal(admin.responseSource, 'direct_knowledge');
    assert.equal(admin.providerSucceeded, false);
    assert.equal(admin.fallbackReason, 'unsafe_generation');
    assert.equal(admin.answer, group.answer);
    assert.equal((await ask(service)).answer, group.answer);
  });
}

test('provider timeout uses authorized direct answer, weak evidence falls back', async () => {
  const error = Object.assign(new Error('sensitive details'), { code: 'CHATBOT_TIMEOUT' });
  const { service } = harness(error);
  assert.equal((await ask(service)).answer, group.answer);
  const result = await simulate(service);
  assert.equal(result.responseSource, 'direct_knowledge');
  assert.equal(result.fallbackReason, 'provider_timeout');
  assert.equal(result.providerSucceeded, false);
  const weak = harness(error, [row(group.question, 'See help.')]);
  assert.deepEqual(await ask(weak.service), { answer: 'Safe fallback.', outcome: 'safe_fallback' });
});

test('exact question, alias and private balance bypass inference', async () => {
  const { service, calls } = harness(natural, [{ ...group, aliases: ['Team booking'] }], {
    walletBalanceService: { getOwnWalletBalance: async () => ({ currency: 'LKR', balance: '37.00' }) },
  });
  assert.equal((await ask(service, group.question)).answer, group.answer);
  assert.equal((await ask(service, 'Team booking')).answer, group.answer);
  assert.match((await ask(service, 'What is my current balance in wallet?')).answer, /37\.00/);
  assert.equal((await simulate(service, 'My wallet balance')).outcome, 'access_restricted');
  assert.deepEqual(calls, []);
});

const facilities = [
  row('FitPod facilities', 'FitPod provides lockers.'),
  row('Gym amenities', 'Showers are available.', { id: 'source-2', rank: 0.3 }),
  row('Facilities guide', 'Unauthorized facts.', { id: 'denied', rank: 0.8 }),
  row('Individual booking', 'Book a pod.', { id: 'unrelated', rank: 0.9 }),
];
const combined = '[Knowledge 1] FitPod offers lockers.\n[Knowledge 2] There are showers available.';
test('combine compatible approved facts using validated references over mocked Gemini transport', async () => {
  let body;
  const provider = createGeminiProvider({
    getConfig: () => ({ apiKey: 'fixture', model: 'gemini-3.5-flash-lite', timeoutMs: 8000, maxOutputTokens: 512, maxConcurrency: 2 }),
    fetchImpl: async (_, options) => {
      body = JSON.parse(options.body);
      return { ok: true, status: 200, json: async () => ({
        candidates: [{ content: { parts: [{ text: combined }] }, finishReason: 'STOP' }],
      }) };
    },
  });
  const { service } = harness(null, facilities, { provider });
  const result = await ask(service, 'What facilities are there?');
  assert.equal(result.answer, 'FitPod offers lockers.\nThere are showers available.');
  const wire = JSON.stringify(body);
  assert.match(wire, /\[Knowledge 2\]/);
  assert.doesNotMatch(wire, /Unauthorized|Individual booking|private earlier context|verified-customer|What facilities are there/);
});
test('a valid-looking evidence number cannot authorize an unsupported claim', async () => {
  for (const text of [combined.replace('showers', 'free showers'), combined.replace('2]', '3]'),
    combined.replace('2]', '1]'), combined.replace('lockers', 'showers'), combined.replace('[Knowledge 1] ', '')]) {
    const { service } = harness(text, facilities);
    assert.equal((await ask(service, 'What facilities are there?')).outcome, 'safe_fallback');
  }
});

test('rate limits stay enforced and never trigger a provider call or recovery', async () => {
  const { service, calls } = harness(natural, [group], {
    rateLimiter: { consumeProvider() { throw Object.assign(new Error(), { code: 'CHATBOT_RATE_LIMITED' }); } },
  });
  await assert.rejects(ask(service), { code: 'CHATBOT_PROVIDER_RATE_LIMITED' });
  assert.deepEqual(calls, []);
});

test('a how-to purpose selects a fixed instruction without disclosing the question', async () => {
  const question = 'How do I make a group booking?';
  const guidance = row(group.question, 'Select Group Booking, then invite friends.');
  const { service, calls } = harness('Choose Group Booking and invite your friends.', [guidance]);
  const result = await simulate(service, question);
  assert.equal(result.responseSource, 'gemini');
  assert.match(calls[0].question, /supported steps in order/);
  assert.ok(!JSON.stringify(calls[0]).includes(question));
  const weak = harness('You can book together.', [row(group.question, 'You can book as a group.')]);
  assert.equal((await ask(weak.service, question)).outcome, 'safe_fallback');
});

test('binding checks preserve actor, sequence, negative rules and amounts', () => {
  for (const [source, answer] of [
    ['Only members can use lockers.', 'You can use lockers.'],
    ['Lockers are available for members.', 'Lockers are available.'],
    ['The host must invite the participant.', 'The participant must invite the host.'],
    ['Choose a pod, then choose a time slot.', 'Choose a time slot, then choose a pod.'],
    ['You cannot cancel after payment.', 'You can cancel after payment.'],
    ['Pay LKR 500 before confirmation.', 'Pay LKR 500 after confirmation.'],
    ['You can reserve a pod.', 'Your pod is booked.'],
    ['Choose a pod and pay.', 'Pay and choose a pod.'],
  ]) assert.equal(groundedAnswer(answer, [row('Booking instructions', source)], 'booking'), null, answer);
});

test('same words in a new sentence structure can preserve material conditions', () => {
  const source = row('Group reservations', 'All participants must accept the invitation before confirmation.');
  const text = 'Every participant has to accept the invite prior to confirming.';
  assert.equal(groundedAnswer(text, [source], 'group_booking'), text);
});

test('single-source provider recovery cannot use a denied or stale publication', async () => {
  const { service, calls } = harness(new Error('provider error'), [{ ...group, id: 'denied' }]);
  assert.equal((await ask(service)).outcome, 'external_knowledge_not_authorized');
  assert.deepEqual(calls, []);
  const stale = harness(new Error('provider error'), [group], {
    externalKnowledgeAuthorizer: async request => ({ ...request, authorized: true, publishedVersion: 6 }),
  });
  assert.equal((await ask(stale.service)).outcome, 'external_knowledge_not_authorized');
  assert.deepEqual(stale.calls, []);
});
