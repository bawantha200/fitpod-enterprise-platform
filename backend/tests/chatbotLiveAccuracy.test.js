'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatbotService, classifyPublicIntent, normalizeQuestion } = require('../src/modules/chatbot/services/chatbotService');
const { createGeminiProvider } = require('../src/modules/chatbot/services/geminiProvider');

// Synthetic examples, not a copy of production records or an assertion of FitPod policy.
const entry = (question, answer, extra = {}) => ({
  question, answer, id: 'public-test', rank: 0.5, version: 2, access_level: 'PUBLIC',
  is_active: true, category_active: true, approved_at: '2025-01-01', approved_by: 'fixture', ...extra,
});
const group = entry('Can I make a group booking?', 'Yes, choose Group Booking and invite friends.');
const solo = entry('How do I book a pod?', 'Choose a time slot and confirm your reservation.');
const facilities = entry('What facilities are there?', 'We provide lockers and gym equipment.');
const cancellation = entry('How do I cancel my booking?', 'Open Bookings, select your booking and choose Cancel.');
const refund = entry('Refund guidance', 'Refunds are available only for eligible bookings.');
const cafe = entry('How do I order food from the cafe?', 'Open the cafe menu, select your food and confirm the order.');
const cases = [
  ['Can I make group booking?', group, 'Absolutely! Pick Group Booking, then invite your friends.'],
  ['Group booking can I make?', group, 'Yes! To reserve together, choose Group Booking and invite your friends.'],
  ['Can I book with my friends?', group, 'Of course! Select Group Booking and invite your friends to join you.'],
  ['How do I book a pod alone?', solo, 'Sure! Pick a convenient slot and confirm your booking.'],
  ['What facilities does FitPod offer?', facilities, 'Our gym equipment and lockers are available for you.'],
  ['How can I cancel my booking?', cancellation, 'Open Bookings, pick the reservation you want and select Cancel.'],
  ['Can I get a refund?', refund, 'You can get a refund only for an eligible reservation.'],
  ['How can I order food?', cafe, 'First, open the cafe menu. Pick your food, then confirm your order.'],
];

const admin = (service, question, accessLevel = 'GUEST') => service.answerAdminTest({ question, accessLevel, testMode: 'live_ai' });
function setup(rows, response, overrides = {}) {
  const calls = [];
  const service = createChatbotService({
    runtimeEnvironment: 'development', allowLiveInference: true, allowAdminLiveInference: true,
    settingsRepository: { getPublicSettings: async () => ({ enabled: true, fallback_message: 'Fallback', sign_in_guidance: 'Sign in' }) },
    knowledgeRepository: {
      getExactMatches: async ({ normalizedQuestion, accessLevels }) => rows.filter(item =>
        accessLevels.includes(item.access_level) && [item.question, ...(item.aliases || [])]
          .some(label => normalizeQuestion(label) === normalizedQuestion)),
      searchPublished: async ({ accessLevels }) => rows.filter(item => accessLevels.includes(item.access_level)),
    },
    provider: { generateAnswer: async input => { calls.push(input); return { answer: response }; } },
    externalKnowledgeAuthorizer: async request => ({ ...request, authorized: true }),
    walletBalanceService: { getOwnWalletBalance: async () => { throw new Error('Unexpected lookup'); } },
    ...overrides,
  });
  return { calls, service };
}

const variations = [
  ['Could you explain what services FitPod provides?', 'What is FitPod?', 'FitPod offers private gym pods.'],
  ['What can the FitPod assistant help me with?', 'What can the FitPod Assistant do?', 'The assistant provides general information.'],
  ['What steps should I follow to reserve a private gym pod?', 'How do I book a gym pod?', 'Select a pod and review your booking.'],
  ['Is it possible for several friends to reserve a gym session together?', 'Can I make a group booking?', 'Select Group Booking and invite friends.'],
  ['Where should I look to find my past gym reservations?', 'How do I view my previous bookings?', 'Visit My Bookings to view previous sessions.'],
  ['Where can I view my wallet balance?', 'How do I check my wallet balance?', 'Visit the Wallet section to view your balance.'],
  ['What steps are needed to add funds to my FitPod wallet?', 'How do I top up my wallet?', 'Choose Add Money in the Wallet section.'],
  ['What is the process for purchasing meals through FitPod?', 'How do I order food from the FitPod Cafe?', 'Select food from the cafe menu.'],
  ['How can I connect with another customer as a friend?', 'How do I add friends on FitPod?', 'Select Add Friend to send a request.'],
  ['How do I accept a request from a friend?', 'How do I accept a friend request?', 'Select Accept in received requests.'],
  ['What should I do to change my personal profile details?', 'How do I update my profile?', 'If profile editing is unavailable on mobile, use the website.'],
  ['Could you walk me through bicycle storage?', 'Where is bicycle storage available in the building?', 'Bicycle storage is near reception.'],
];
const topics = variations.map(([, title, answer], index) => entry(title, answer, { id: 'topic-' + index }));
for (const [index, [question]] of variations.entries()) {
  test('non-exact retrieval with competing entries: ' + question, async () => {
    const expected = topics[index];
    assert.ok(topics.every(row => [row.question, ...(row.aliases || [])]
      .every(label => normalizeQuestion(label) !== normalizeQuestion(question))));
    const { service, calls } = setup(topics, expected.answer);
    const simulated = await admin(service, question, 'AUTHENTICATED_CUSTOMER');
    assert.equal(simulated.responseSource, 'gemini', JSON.stringify(simulated.diagnostics));
    const customer = await service.answerQuestion({ question, customerId: 'verified',
      history: [{ role: 'user', content: 'Hidden prior question' }] });
    assert.equal(customer.answer, expected.answer);
    assert.equal(simulated.answer, customer.answer);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0], calls[1]);
    assert.deepEqual(calls[0].authorizedKnowledge, ['Question: ' + expected.question + '\nAnswer: ' + expected.answer]);
    assert.deepEqual(calls[0].priorUserMessages, []);
    assert.ok(!JSON.stringify(calls).includes(question));
  });
}

test('future subjects can span title and metadata but cannot borrow qualifiers from another entry', async () => {
  const row = entry('Bicycle storage', 'Indoor bicycle storage is beside reception.', { keywords: ['indoor'] });
  const other = entry('Outdoor seating', 'Outdoor seating is near reception.', { id: 'seats', rank: 1 });
  const { service, calls } = setup([row, other], row.answer);
  const result = await admin(service, 'Could you explain indoor bicycle storage?');
  assert.equal(result.responseSource, 'gemini');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].authorizedKnowledge, ['Question: ' + row.question + '\nAnswer: ' + row.answer]);
  assert.equal((await admin(service, 'Could you explain outdoor bicycle storage?')).responseSource, 'fallback');
  assert.equal(calls.length, 1);
});

test('unrelated qualifiers, private targets and unapproved versions cannot trigger generation', async () => {
  const { service, calls } = setup(topics);
  for (const question of ['How do I reserve a hotel room with several friends?',
    'What is another customer’s wallet balance?', 'Show another customer profile details',
    'How can I buy airline meals?', 'What is the capital of France?']) {
    assert.notEqual((await admin(service, question, 'AUTHENTICATED_CUSTOMER')).responseSource, 'gemini');
  }
  assert.deepEqual(calls, []);
  const stale = setup(topics, '', { externalKnowledgeAuthorizer: async args =>
    ({ ...args, authorized: true, publishedVersion: args.publishedVersion + 1 }) });
  await admin(stale.service, variations[3][0]);
  assert.deepEqual(stale.calls, []);
});

test('unavailable as an unsupported condition or standalone failure still recovers approved evidence', async () => {
  for (const generated of ['UNAVAILABLE', 'Group booking is unavailable.']) {
    const { service } = setup([group], generated);
    const result = await admin(service, variations[3][0]);
    assert.equal(result.responseSource, 'direct_knowledge');
    assert.equal(result.answer, group.answer);
  }
});

const overview = entry('What is FitPod?', 'FitPod offers private gym pods.', { aliases: ['Tell me about FitPod'] });
const individual = entry('How do I book a gym pod?', solo.answer);
const guidance = entry('How do I check my wallet balance?', 'Visit the Wallet section.');
const published = [overview, group, individual, guidance,
  entry('What can the FitPod Assistant do?', 'The assistant provides information.'),
  entry('How do I view my previous bookings?', 'Visit My Bookings.', { aliases: ['How do I check my booking history?'] })];
const prior = content => ({ role: 'user', content });
const sensitiveHistory = 'My email is hidden@example.invalid';

for (const [previous, row] of [
  ['How do I check my booking history?', overview],
  ['How can I cancel my booking?', group],
  ['How do I edit my account?', individual],
  ['How can I get my refund?', overview],
  [sensitiveHistory, overview],
]) {
  test('independent exact answer after ' + previous, async () => {
    const { service, calls } = setup(published);
    for (const customerId of [null, 'verified']) {
      await service.answerQuestion({ question: previous, customerId });
      const result = await service.answerQuestion({ question: row.question, customerId, history: [prior(previous)] });
      assert.deepEqual(result, { outcome: 'answered', answer: row.answer });
    }
    assert.equal(calls.length, 0);
  });
}

test('Web and Mobile four-message history preserves exact and alias parity with both Admin access levels', async () => {
  const { service, calls } = setup(published);
  const history = [sensitiveHistory, 'How do I edit my account?', 'Okay', 'How do I check my booking history?'].map(prior);
  for (const row of published) {
    for (const question of [row.question, ...(row.aliases || []), ...(row === overview ? ['What is fitpod'] : [])]) {
      for (const customerId of [null, 'verified']) {
        const expected = !customerId && row === guidance
          ? { outcome: 'sign_in_required', answer: 'Sign in' } : { outcome: 'answered', answer: row.answer };
        assert.deepEqual(await service.answerQuestion({ question, customerId, history }), expected, question);
        const simulated = await admin(service, question, customerId ? 'AUTHENTICATED_CUSTOMER' : 'GUEST');
        assert.equal(simulated.answer, expected.answer);
        assert.equal(simulated.outcome, expected.outcome);
      }
    }
  }
  assert.deepEqual(calls, []);
});

test('sensitive history cannot change retrieval, response or provider payload', async () => {
  const [question, row, response] = cases[0];
  const { service, calls } = setup([row], response);
  for (const history of [[], [prior(sensitiveHistory), prior('How can I cancel my booking?')]]) {
    assert.deepEqual(await service.answerQuestion({ question, history }), { outcome: 'answered', answer: response });
  }
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
  assert.deepEqual(calls[1].priorUserMessages, []);
  assert.ok(!JSON.stringify(calls).includes(question));
  assert.deepEqual(calls[1].authorizedKnowledge, ['Question: ' + row.question + '\nAnswer: ' + row.answer]);
});

test('discarding history preserves current sensitivity, history validation and verified wallet routing', async () => {
  const ids = [];
  const { service, calls } = setup(published, '', { walletBalanceService: {
    getOwnWalletBalance: async id => { ids.push(id); return { currency: 'LKR', balance: '12.34' }; },
  } });
  const history = [prior(sensitiveHistory)];
  const ask = question => service.answerQuestion({ question, history, customerId: 'verified' });
  assert.equal((await ask(sensitiveHistory)).outcome, 'safe_fallback');
  assert.equal((await ask("What is my friend's wallet balance?")).outcome, 'unsupported_or_ambiguous_intent');
  const question = 'What is my wallet balance?';
  assert.equal((await service.answerQuestion({ question, history })).outcome, 'sign_in_required');
  assert.equal((await admin(service, question, 'AUTHENTICATED_CUSTOMER')).outcome, 'access_restricted');
  assert.match((await ask(question)).answer, /LKR 12\.34/);
  assert.deepEqual(ids, ['verified']);
  for (const invalid of [null, [prior('x'.repeat(501))], Array(5).fill(prior('Hi')), [{ role: 'assistant', content: 'Hi' }]]) {
    await assert.rejects(service.answerQuestion({ question: overview.question, history: invalid }), { code: 'CHATBOT_INVALID_REQUEST' });
  }
  assert.deepEqual(calls, []);
});

for (const [question, row, response] of cases) {
  test('manual regression with synthetic knowledge: ' + question, async () => {
    const { service, calls } = setup([row, { ...entry('Profile changes', 'Update your profile.'), rank: 1 }], response);
    const result = await admin(service, question);
    assert.equal(result.responseSource, 'gemini', JSON.stringify(result.diagnostics));
    assert.equal(result.answer, response);
    assert.equal(result.diagnostics.grounding, 'accepted');
    assert.equal(result.diagnostics.provider, 'parsed');
    assert.equal(result.diagnostics.evidenceCount, 1);
    assert.equal(result.providerSucceeded, true);
    assert.deepEqual(await service.answerQuestion({ question }), { answer: response, outcome: 'answered' });
    assert.deepEqual(calls[0], calls[1]);
    assert.deepEqual(calls[0].priorUserMessages, []);
    assert.ok(!JSON.stringify(calls).includes(question));
    assert.deepEqual(calls[0].authorizedKnowledge, ['Question: ' + row.question + '\nAnswer: ' + row.answer]);
  });
}

test('four manual controls preserve direct, conversational and unsupported routing', async () => {
  const { service, calls } = setup([group], 'Unexpected');
  assert.equal((await admin(service, group.question)).answer, group.answer);
  for (const text of ['Thank you', 'Okay']) assert.equal((await admin(service, text)).outcome, 'answered');
  assert.equal((await admin(service, 'What is the capital of France?')).responseSource, 'fallback');
  assert.deepEqual(calls, []);
});

test('possessive instructional questions are distinct from record access', async () => {
  for (const [question, intent] of [
    ['How can I get my refund?', 'refund'], ['How can I edit my profile?', 'profile_guidance'],
    ['How do I check my wallet balance?', 'wallet_guidance'], ['How do I view my booking history?', 'booking_history_guidance'],
    ['How can I create my account?', 'registration'], ['How do I cancel my reservation?', 'cancellation'],
    ['Where can I find my wallet?', 'wallet_guidance'],
  ]) assert.equal(classifyPublicIntent(question)?.intent, intent, question);
  const { service, calls } = setup([cancellation, group, refund], 'Unexpected');
  for (const question of ['Cancel my booking now', 'Can you cancel my reservation?', 'Please refund my payment',
    'What is my booking status?', "What is my friend's wallet balance?", 'How do I see my refund status?',
    'How do I cancel my booking BK-12345?', 'How do I cancel my booking using my password?']) {
    assert.notEqual((await admin(service, question, 'AUTHENTICATED_CUSTOMER')).outcome, 'answered', question);
    assert.notEqual((await service.answerQuestion({ question, customerId: 'customer' })).outcome, 'answered', question);
  }
  assert.deepEqual(calls, []);
});

test('authenticated guidance stays local, simulated access never loads a real record', async () => {
  const question = 'How can I cancel my booking?';
  const restricted = { ...cancellation, access_level: 'AUTHENTICATED_CUSTOMER' };
  const { service, calls } = setup([restricted], 'Unexpected');
  assert.equal((await admin(service, question)).responseSource, 'fallback');
  const simulated = await admin(service, question, 'AUTHENTICATED_CUSTOMER');
  assert.equal(simulated.responseSource, 'direct_knowledge');
  assert.equal(simulated.answer, restricted.answer);
  assert.equal((await service.answerQuestion({ question, customerId: 'verified' })).answer, restricted.answer);
  assert.equal((await service.answerQuestion({ question })).answer, 'Fallback');
  assert.deepEqual(calls, []);
});

test('successful parse, rejected grounding, and approved recovery have separate diagnostics', async () => {
  for (const [question, row] of cases) {
    const { service } = setup([row], 'It is always free, guaranteed in 15 minutes.');
    const result = await admin(service, question);
    assert.equal(result.diagnostics.provider, 'parsed');
    assert.equal(result.diagnostics.grounding, 'material_conditions');
    assert.equal(result.diagnostics.recovery, 'direct_knowledge', question);
    assert.equal(result.providerSucceeded, true);
    assert.equal(result.responseSource, 'direct_knowledge');
    assert.equal(result.answer, row.answer);
    assert.deepEqual(await service.answerQuestion({ question }), { answer: row.answer, outcome: 'answered' });
  }
});

test('invalid provider transport format and timeout are distinct from post-parse rejection', async () => {
  const invalid = createGeminiProvider({
    getConfig: () => ({ apiKey: 'fixture', model: 'gemini-3.5-flash-lite', timeoutMs: 1000, maxOutputTokens: 512, maxConcurrency: 1 }),
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ candidates: [] }) }),
  });
  for (const [provider, reason] of [[invalid, 'invalid_format'], [{ generateAnswer: async () => {
    throw Object.assign(new Error('private error'), { code: 'CHATBOT_TIMEOUT' });
  } }, 'timeout']]) {
    const { service } = setup([group], null, { provider });
    const result = await admin(service, cases[0][0]);
    assert.equal(result.diagnostics.provider, reason);
    assert.equal(result.diagnostics.grounding, 'not_run');
    assert.equal(result.providerSucceeded, false);
    assert.equal(result.answer, group.answer);
    assert.doesNotMatch(JSON.stringify(result), /private error/);
  }
});

test('development-only diagnostics separate retrieval, access and authorization without disclosing data', async () => {
  for (const [rows, stage] of [[[], 'no_visible_knowledge'], [[solo], 'irrelevant_evidence'],
    [[{ ...group, is_active: false }], 'no_eligible_entries'], [[group], 'external_authorization']]) {
    const { service, calls } = setup(rows, null, { externalKnowledgeAuthorizer: async () => null });
    const result = await admin(service, cases[0][0]);
    assert.equal(result.diagnostics.stage, stage);
    assert.equal(result.responseSource, 'fallback');
    assert.deepEqual(calls, []);
  }
  const { service } = setup([], null);
  const privateResult = await admin(service, 'What is my wallet balance?', 'AUTHENTICATED_CUSTOMER');
  assert.equal(privateResult.diagnostics.stage, 'access_restriction');
  assert.doesNotMatch(JSON.stringify(privateResult.diagnostics), /What is my|customerId|history|secret/);
  assert.equal((await admin(setup([group], null, { runtimeEnvironment: 'production' }).service, cases[0][0])).diagnostics, undefined);
});

test('future Admin topic supports natural paraphrase, unrelated generation is not accepted', async () => {
  const row = entry('Bicycle storage area', 'The bicycle storage area is near reception.');
  const question = 'Where is the storage area for bicycles?';
  const natural = 'You can find bicycle storage close to reception.';
  const result = await admin(setup([row], natural).service, question);
  assert.equal(result.responseSource, 'gemini');
  assert.equal(result.answer, natural);
  const bad = await admin(setup([row], 'Book a pod today.').service, question);
  assert.equal(bad.responseSource, 'direct_knowledge');
  assert.equal(bad.answer, row.answer);
});

test('a relevant title cannot rescue unrelated prose or a wrong booking type', async () => {
  for (const answer of ['Use the cafe menu to order food.', 'Choose Individual Booking.', 'See help.']) {
    const { service } = setup([{ ...group, answer }], 'I have booked it for you.');
    const result = await admin(service, cases[0][0]);
    assert.equal(result.responseSource, 'fallback');
    assert.equal(result.diagnostics.grounding, 'unsafe_content');
    assert.notEqual(result.diagnostics.recovery, 'direct_knowledge');
    assert.equal(result.answer, 'Fallback');
  }
});

test('the same topic cannot justify new operational claims', async () => {
  for (const answer of ['Choose Group Booking, invite friends and upload ID.', 'Choose Group Booking and invite friends within 2 hours.',
    'Group Booking is free. Choose Group Booking and invite friends.', 'Only members can choose Group Booking and invite friends.',
    'Choose Group Booking and invite friends. Your booking is confirmed.', 'Choose Group Booking, invite friends and order food.']) {
    const result = await admin(setup([group], answer).service, cases[0][0]);
    assert.equal(result.responseSource, 'direct_knowledge', answer);
    assert.equal(result.answer, group.answer);
    assert.notEqual(result.diagnostics.grounding, 'accepted');
  }
});

// Published PUBLIC examples supplied in the Phase 10.5.2 report, replayed offline.
const sharedBooking = entry('Can I make a group booking?',
  'FitPod supports group bookings. Customers can use the group booking feature to organize a shared gym session, subject to availability and applicable group booking requirements.',
  { version: 1, aliases: ['Can I book with friends?'] });
const podBooking = entry('How do I book a gym pod?',
  'Sign in to your FitPod account, select an available gym pod and time slot, review the booking details, and complete the required payment process.');
const groupReply = 'Absolutely! You can book a shared gym session through Group Booking, subject to availability and the applicable group booking requirements.';
const podReply = '1. Log in to your FitPod account.\n2. Choose an available gym pod and time slot.\n3. Check your booking details.\n4. Complete the required payment.';
const groupQuery = 'Group booking can I make?';
const soloQuery = 'How do I book a pod alone?';
function offlineAdapter(payload, bodies, status = 200) {
  return createGeminiProvider({
    getConfig: () => ({ apiKey: 'test-only', model: 'gemini-3.5-flash-lite', timeoutMs: 1000, maxOutputTokens: 512, maxConcurrency: 1 }),
    fetchImpl: async (_, options) => {
      bodies.push(JSON.parse(options.body));
      return { ok: status === 200, status, json: async () => typeof payload === 'string'
        ? { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: payload }] } }] } : payload };
    },
  });
}
for (const [query, source, reply] of [[groupQuery, sharedBooking, groupReply], [soloQuery, podBooking, podReply]]) {
  test('single evidence replay: ' + query, async () => {
    for (const [text, kind] of [[source.answer, 'identical'], [reply, 'paraphrase'], [source.answer.toUpperCase(), 'format_only']]) {
      for (const prefix of ['', '[Knowledge 1] ', '  [Knowledge 1]\n']) {
        const bodies = [];
        const { service } = setup([sharedBooking, podBooking], null, { provider: offlineAdapter(prefix + text, bodies) });
        const result = await admin(service, query);
        assert.equal(result.responseSource, 'gemini', JSON.stringify(result.diagnostics));
        assert.equal(result.answer, text);
        assert.equal(result.diagnostics.generation, kind);
        assert.equal(result.diagnostics.reference, prefix ? 'leading_removed' : 'none');
        assert.equal(result.diagnostics.transport, 'http_success');
        assert.equal(result.diagnostics.provider, 'parsed');
        assert.equal(result.diagnostics.grounding, 'accepted');
        assert.equal(result.diagnostics.recovery, 'not_run');
        assert.doesNotMatch(JSON.stringify(result.diagnostics), /Knowledge 1|test-only|Customers can|gym pod/);
        const customer = await service.answerQuestion({ question: query, customerId: 'customer-marker',
          history: [{ role: 'user', content: 'prior-marker' }] });
        assert.deepEqual(customer, { answer: text, outcome: 'answered' });
        assert.deepEqual(bodies[0], bodies[1]);
        const wire = JSON.stringify(bodies[0]);
        assert.ok(wire.includes(source.answer));
        assert.ok(!wire.includes(query));
        assert.doesNotMatch(wire, /\[Knowledge|customer-marker|prior-marker|test-only/);
        assert.match(wire, /Never include citations/);
        assert.match(wire, /Preserve every condition/);
      }
    }
  });
}

for (const [label, output] of [
  ['wrong number', '[Knowledge 2] ' + groupReply],
  ['duplicate', '[Knowledge 1] [Knowledge 1] ' + groupReply],
  ['embedded', 'Absolutely! [Knowledge 1] ' + groupReply],
  ['trailing', groupReply + ' [Knowledge 1]'],
  ['fabricated', '[Evidence 1] ' + groupReply],
  ['disguised', '\uff3bKnowledge 1\uff3d ' + groupReply],
  ['malformed', '[Knowledge 1]' + groupReply],
  ['empty', '[Knowledge 1] \n'],
]) {
  test('reference rejection: ' + label, async () => {
    const result = await admin(setup([sharedBooking], output).service, groupQuery);
    assert.equal(result.responseSource, 'direct_knowledge');
    assert.equal(result.answer, sharedBooking.answer);
    assert.equal(result.diagnostics.reference, 'invalid');
    assert.equal(result.diagnostics.grounding, 'invalid_reference');
    assert.equal(result.diagnostics.generation, 'not_accepted');
  });
}

test('prefix removal never hides unsupported facts, missing conditions or incorrect topics', async () => {
  for (const [query, source, text] of [
    [groupQuery, sharedBooking, groupReply + ' It costs LKR 900.'],
    [groupQuery, sharedBooking, groupReply.replace('availability and ', '')],
    [groupQuery, sharedBooking, groupReply.replace(' and the applicable group booking requirements', '')],
    [groupQuery, sharedBooking, podReply],
    [soloQuery, podBooking, groupReply],
    [soloQuery, podBooking, podReply.replace('3. Check your booking details.\n', '')],
    [soloQuery, podBooking, podReply.replace('required payment', 'optional payment')],
    [soloQuery, podBooking, podReply + ' Send your password.'],
  ]) {
    const result = await admin(setup([source], '[Knowledge 1] ' + text).service, query);
    assert.equal(result.responseSource, 'direct_knowledge', text);
    assert.equal(result.answer, source.answer);
    assert.equal(result.diagnostics.reference, 'leading_removed');
    assert.notEqual(result.diagnostics.grounding, 'accepted');
    assert.equal(result.diagnostics.generation, 'not_accepted');
  }
});

test('multi-entry protocol remains independently grounded and strips source markers', async () => {
  const bodies = [];
  const rows = [entry('FitPod facilities', 'FitPod provides lockers.'),
    entry('Gym amenities', 'Showers are available.', { id: 'second', rank: 0.3 })];
  const good = '[Knowledge 1] FitPod offers lockers.\n[Knowledge 2] Showers are available.';
  const query = 'What facilities are there?';
  const result = await admin(setup(rows, null, { provider: offlineAdapter(good, bodies) }).service, query);
  assert.equal(result.answer, 'FitPod offers lockers.\nShowers are available.');
  assert.equal(result.diagnostics.reference, 'multiple');
  assert.equal(result.diagnostics.generation, 'paraphrase');
  assert.match(JSON.stringify(bodies[0]), /\[Knowledge 1\].*\[Knowledge 2\]/);
  for (const bad of [good.replace('lockers', 'showers'), good.replace('[Knowledge 2]', '[Knowledge 1]'),
    good.replace('[Knowledge 1] ', ''), good + ' [Knowledge 1]']) {
    const rejected = await admin(setup(rows, bad).service, query);
    assert.equal(rejected.responseSource, 'fallback');
    assert.equal(rejected.diagnostics.generation, 'not_accepted');
  }
});

test('development diagnostics distinguish HTTP success from failed parsing and HTTP errors', async () => {
  for (const status of [200, 503]) {
    const provider = offlineAdapter({ candidates: [] }, [], status);
    const result = await admin(setup([sharedBooking], null, { provider }).service, groupQuery);
    assert.equal(result.diagnostics.transport, status === 200 ? 'http_success' : 'no_http_success');
    assert.equal(result.diagnostics.provider, status === 200 ? 'invalid_format' : 'failed');
    assert.equal(result.diagnostics.grounding, 'not_run');
    assert.equal(result.diagnostics.recovery, 'direct_knowledge');
    assert.equal(result.diagnostics.generation, 'not_accepted');
  }
});

test('exact alias, missing facilities knowledge and private assistance make zero provider requests', async () => {
  const bodies = [];
  const { service } = setup([sharedBooking], null, {
    provider: offlineAdapter(groupReply, bodies),
    walletBalanceService: { getOwnWalletBalance: async () => ({ currency: 'LKR', balance: '20.00' }) },
  });
  assert.equal((await admin(service, 'Can I book with friends?')).answer, sharedBooking.answer);
  const missing = await admin(service, 'What facilities does FitPod offer?');
  assert.equal(missing.responseSource, 'fallback');
  assert.equal(missing.diagnostics.transport, 'not_called');
  assert.equal(missing.diagnostics.generation, 'not_accepted');
  assert.match((await service.answerQuestion({ question: 'What is my current balance in wallet?', customerId: 'customer' })).answer, /20\.00/);
  assert.deepEqual(bodies, []);
});
