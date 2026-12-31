'use strict';

const { classify, words } = require('./chatbotIntent');

// This is a conservative English claim check, not a proof of entailment. Keep
// polarity and obligations separate from the looser retrieval vocabulary.
const concepts = {
  book: 'reserve reserving reservation reservations booking bookings booked',
  group: 'groups shared together',
  individual: 'individually solo alone single',
  select: 'selecting selected choose choosing pick tap click',
  open: 'opening visit navigate',
  confirm: 'confirming confirmation',
  invite: 'inviting invitation invitations',
  accept: 'accepting accepted',
  friend: 'friends', customer: 'customers users user', member: 'members',
  participant: 'participants people persons', pod: 'pods', slot: 'slots',
  available: 'availability', offer: 'offers provides provide includes include features feature',
  facility: 'facilities amenities amenity', locker: 'lockers', shower: 'showers',
  cafe: 'cafeteria', payment: 'payments', refund: 'refunds', cancel: 'cancellation cancellations',
  cost: 'costs price prices fee fees', hour: 'hours hr hrs', minute: 'minutes mins min',
  day: 'days', week: 'weeks', require: 'requires required mandatory must necessary',
  allow: 'allowed permits permitted', always: 'guaranteed guarantee guarantees',
  maximum: 'max', not: 'never prohibited forbidden',
  time: 'times', check: 'view see review', section: 'sections', use: 'using',
  start: 'begin starting begins starts', complete: 'finish', create: 'make', add: 'adding',
  organizer: 'organiser', session: 'sessions', option: 'options', method: 'methods',
  show: 'display displays shows', find: 'locate', previous: 'past old',
};
const aliases = new Map(Object.entries(concepts).flatMap(([key, list]) =>
  list.split(' ').map(word => [word, key])));
const filler = new Set(('a an the you your yours we our it its this that these those there here are is be being been '
  + 'has have had was were do does can to of in for by on from at with via as into through and then next '
  + 'first finally please just simply sure yes so how what when where which who fitpod also').split(' '));
const numbers = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const canonical = text => text.normalize('NFKC').toLowerCase()
  .replace(/^(?:absolutely|certainly|of course|sure thing|yes|great question)[!,.: ]+/i, '')
  .replace(/^[ \t]*(?:[-*]|(?:step )?[1-9][.):])[ \t]+(?=[a-z])/gm, '')
  .replace(/\b(?:after that|once that is done|to get started)\b/g, 'then')
  .replace(/\b(?:head over to|go into|navigate to)\b/g, 'open')
  .replace(/\b(?:in order to|so that you can)\b/g, 'to')
  .replace(/\b(?:as long as|provided that)\b/g, 'if')
  .replace(/\b(?:each|every) (participant|member|friend)\b/g, 'all $1')
  .replace(/\b(?:all of the|all of your)\b/g, 'all')
  .replace(/\b(?:cannot|can't|can not|must not|may not|not permitted to|not allowed to)\b/g, 'not')
  .replace(/\byou can (?:also )?choose to\b/g, 'you can')
  .replace(/[’]/g, "'").replace(/\b(?:can't|cannot|won't|isn't|aren't|don't|doesn't)\b/g, 'not')
  .replace(/\b(?:need(?:s)? to|have to|has to|is required to|are required to)\b/g, 'require')
  .replace(/\b(?:up to|no more than|at most|a maximum of)\b/g, 'maximum')
  .replace(/\b(?:at least|no fewer than|a minimum of)\b/g, 'minimum')
  .replace(/\b(?:prior to|ahead of)\b/g, 'before').replace(/\bfollowing\b/g, 'after')
  .replace(/\b(?:sign(?:ing)?|log(?:ging)?) (?:in|into)\b/g, 'login')
  .replace(/\b(?:go to|head to)\b/g, 'open').replace(/\btime slots?\b/g, 'slot')
  .replace(/\b(?:bookings?|reservations?) can be made\b/g, 'book')
  .replace(/\b(?:on your own|by yourself)\b/g, 'individual')
  .replace(/\b(?:as a group|in groups|with (?:your )?friends)\b/g, 'group')
  .replace(/\b(?:make|create|place) (?:a |an )?(group |individual )?(?:booking|reservation)\b/g, '$1book')
  .replace(/\b(?:is|are) (?:allowed|permitted|possible)\b/g, 'can')
  .replace(/\b(?:lkr|rs\.?)\s*(?=\d)/g, 'lkr ')
  .replace(/(\d),(?=\d{3}\b)/g, '$1')
  .replace(/\b(?:you|we)'re\b/g, 'you are').replace(/\byou'll\b/g, 'you will')
  .replace(/caf\u00e9/gu, 'cafe');

const tokens = text => (canonical(text).match(/\d+(?:[.:]\d+)*|[\p{L}]+|[%$£€+<>]/gu) || [])
  .map(word => numbers.includes(word) ? String(numbers.indexOf(word)) : aliases.get(word) || word)
  .filter(word => !filler.has(word));

const material = /^(?:\d.*|[%$£€+<>]|lkr|usd|hour|minute|day|week|month|year|am|pm|before|after|until|within|during|earlier|later|minimum|maximum|more|less|over|under|per|each|every|all|any|only|unless|if|except|or|without|not|no|require|optional|always|automatically|immediately|free|cost|eligible|may|might|will|should|non|individual|unlimited|full|partial|refundable|expire|expires|guest|host|member|participant|organizer|weekday|weekend|daily|valid|invalid|restricted|limited|guarantee|instant|immediate|exclusive|unconditional|penalty|deposit|charge|deadline|advance|complimentary|unavailable|exclusively|impossible|forbidden|penalties|surcharge|discount|daily|monthly|annual|automated|unrestricted|permanent|prerequisite)$/;
const procedure = /^(?:select|open|confirm|invite|accept|submit|login|enter|send|transfer|pay|cancel|upload|download|install|verify|scan|add|remove|delete|register|call|contact|wait|update|approve|complete|subscribe|print|collect|unlock|share|purchase|sign|visit|email|dial|redeem|activate|request|attach|present)$/;
const anchors = /^(?:book|group|pod|wallet|payment|refund|cancel|friend|account|profile|cafe|facility|locker|access|register|location|history|order)$/;
const signature = (list, pattern) => list.filter(token => pattern.test(token)).join(' ');
const same = (a, b, pattern) => signature(a, pattern) === signature(b, pattern);

// Only the exact prefix handled below is removable. Reject other citation
// syntax, including compatibility-width brackets, rather than hiding it.
const hasReference = text => /[\[\u3010]\s*(?:knowledge|source|evidence|reference|\d)|\b(?:knowledge|source|evidence|reference)\s*#?\s*\d/i.test(text.normalize('NFKC'));
const malformedReference = text => hasReference(text) || /[\[\]\u3010\u3011]/.test(text.normalize('NFKC'));
// Reject the standalone sentinel. In prose, "unavailable" is a material condition checked against evidence.
const unsafeFormat = text => hasReference(text) || /^\s*unavailable[.!]?\s*$/i.test(text)
  || /[<>{}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e]|https?:|www\.|\b(?:i have booked|i've booked|we have booked)\b/i.test(text);

// A statement about a completed operation cannot be derived from instructions.
const completedAction = /\b(?:(?:i|we|you)(?:'ve| have)?|(?:your|the) (?:group )?(?:pod|booking|payment|refund|order|profile|account) (?:is|was|has been|has already been)) (?:now |already |successfully )?(?:booked|confirmed|processed|refunded|paid|cancell?ed|updated|reserved|submitted|completed)\b/i;

// Check high-impact claims separately from ordinary wording. An approved
// title can establish scope, but cannot supply amounts, eligibility or steps.
const roles = /^(?:host|organizer|member|customer|participant|guest|friend|staff|admin)$/;
const subjects = /^(?:food|equipment|locker|shower|pool|sauna|parking|wifi|towel|meal|drink|card|cash|wallet|cafe|refund|payment|profile|account|history|order|individual|group)$/;
const binding = /^(?:require|not|only|before|after|unless|if|without|no|except|or|host|organizer|member|customer|participant|guest|friend|accept|invite|confirm|pay|refund|cancel|login|start|end|payment|slot|pod|\d.*)$/;
const reject = (trace, reason) => {
  if (trace) trace.grounding = reason;
  return null;
};

const supported = (answer, entry, intent, trace) => {
  if (!answer || unsafeFormat(answer) || completedAction.test(answer)) return reject(trace, 'unsafe_content');
  // Addressing customers as "you" is appropriate for general guidance.
  // Do not remove qualified roles such as "only members" or "registered customers".
  const audience = text => text.replace(/(^|[.!?]\s+)customers can\b/gi, '$1you can');
  let source = tokens(audience(entry.answer));
  const claim = tokens(audience(answer));
  // In a descriptive overview "allows customers to" addresses the reader.
  // Never drop an eligibility condition, a procedural role or another actor.
  if (intent === 'general_fitpod' && /\b(?:(?:allows?|enables?) customers to|lets? customers)\b/i.test(entry.answer)
    && source.includes('customer') && source.filter(token => roles.test(token)).length === 1 && !claim.includes('customer')
    && !source.some(token => material.test(token) || procedure.test(token))) {
    const descriptors = /^(?:book|private|pod|gym|cafe|natural|nutrition)$/;
    if (source.some(token => descriptors.test(token) && !claim.includes(token))) return reject(trace, 'missing_subject');
    source = source.filter(token => token !== 'customer');
  }
  if (!claim.length) return reject(trace, 'empty_claim');
  if (!same(source, claim, material)) return reject(trace, 'material_conditions');
  if (!same(source, claim, procedure)) return reject(trace, 'procedure_change');
  // The published booking guidance conditions access on availability and
  // applicable requirements. Neither condition may disappear in a summary.
  if (['booking', 'group_booking'].includes(intent)) {
    if (source.includes('available') && !claim.includes('available')) return reject(trace, 'missing_availability');
    if (source.includes('check') && !claim.includes('check')) return reject(trace, 'missing_review');
    const conditions = list => list.some(token => /^(?:requirements?|rules?|conditions?|criteria)$/.test(token));
    if (conditions(source) !== conditions(claim)) return reject(trace, 'booking_conditions');
  }
  const constrained = source.some(token => material.test(token));
  if ((constrained || source.some(token => procedure.test(token) || roles.test(token)))
    && !same(source, claim, binding)) return reject(trace, 'condition_binding');
  if ((intent === 'group_booking' && claim.includes('individual'))
    || (intent === 'booking' && claim.includes('group'))) return reject(trace, 'wrong_booking_type');

  const evidence = new Set([...source, ...tokens(entry.question).filter(token => anchors.test(token))]);
  if (claim.some(token => (subjects.test(token) || roles.test(token)) && !evidence.has(token))) {
    return reject(trace, 'unsupported_subject');
  }
  if (source.some(token => (roles.test(token) || ['group', 'individual', 'pod'].includes(token)
    || (constrained && anchors.test(token))) && !claim.includes(token))) {
    return reject(trace, 'missing_subject');
  }
  // Require a substantive evidence anchor in each factual sentence. Do not
  // require a token-for-token match of introductions, modifiers or prose.
  const facts = source.filter(token => !material.test(token)
    && !['offer', 'use', 'allow', 'available', 'provide', 'help', 'guide', 'information'].includes(token));
  if (!claim.some(token => facts.includes(token))) return reject(trace, 'no_evidence_anchor');
  for (const sentence of canonical(answer).split(/(?:[.!?;]\s+|\n+)/)) {
    const parts = tokens(sentence);
    if (parts.length && !parts.some(token => facts.includes(token))) return reject(trace, 'unrelated_sentence');
  }
  return true;
};

// Only merge closely related descriptive entries. Never splice separate
// policy, price, eligibility, or procedural answers into a new workflow.
const evidenceFor = (entries, intent) => {
  const [first] = entries;
  if (!['facilities', 'general_fitpod', 'cafe'].includes(intent)) return [first];
  const descriptive = entry => classify(entry.question)?.intent === intent
    && !tokens(entry.answer).some(token => material.test(token) || procedure.test(token))
    && !/\b(?:limited|restricted|closed|excluded|except|unavailable|cannot|only)\b/i.test(entry.answer);
  return descriptive(first) ? entries.filter(descriptive) : [first];
};

// One entry has an implicit reference. Multiple entries require a numbered
// source per line. Validate each line against that source alone and strip IDs.
const meetsPurpose = (text, purpose) => purpose !== 'steps'
  || tokens(text).some(token => procedure.test(token) || token === 'use');

// Diagnostic comparison only. Wording differences are not evidence of correctness.
const generationKind = (answer, source) => {
  if (answer === source.trim()) return 'identical';
  const wording = text => text.normalize('NFKC').toLowerCase().match(/[\p{L}\d]+/gu)?.join(' ');
  return wording(answer) === wording(source) ? 'format_only' : 'paraphrase';
};

const groundedAnswer = (text, entries, intent, purpose, trace) => {
  if (typeof text !== 'string' || !text.trim() || text.length > 800) return reject(trace, 'invalid_output');
  if (entries.length === 1) {
    const raw = text.trim();
    const prefix = /^\[Knowledge 1\](?:[ \t\r\n]+|$)/.exec(raw);
    const answer = prefix ? raw.slice(prefix[0].length) : raw;
    if (trace) trace.reference = prefix ? 'leading_removed' : 'none';
    if (!answer || malformedReference(answer)) {
      if (trace) trace.reference = 'invalid';
      return reject(trace, 'invalid_reference');
    }
    if (!meetsPurpose(answer, purpose)) return reject(trace, 'missing_steps');
    if (!supported(answer, entries[0], intent, trace)) return null;
    if (trace) trace.generation = generationKind(answer, entries[0].answer);
    return answer;
  }
  if (!meetsPurpose(text, purpose)) return reject(trace, 'missing_steps');
  if (trace) {
    trace.reference = 'multiple';
    trace.grounding = 'invalid_reference';
  }
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > entries.length) return null;
  const seen = new Set();
  const result = [];
  const originals = [];
  for (const line of lines) {
    const match = /^\[Knowledge ([1-3])\] (.+)$/.exec(line);
    if (!match) return null;
    const index = Number(match[1]) - 1;
    if (!entries[index] || seen.has(index) || malformedReference(match[2]) || !supported(match[2], entries[index], intent, trace)) return null;
    seen.add(index);
    result.push(match[2].trim());
    originals.push(entries[index].answer.trim());
  }
  if (!seen.has(0)) return null;
  if (trace) trace.generation = generationKind(result.join('\n'), originals.join('\n'));
  return result.join('\n');
};

// Ranking already checked the approved title/alias against the question.
// Answers are prose, so do not run the question classifier over their clauses.
const directAnswer = (entries, intent, purpose, trace) => {
  const fail = reason => {
    if (trace) trace.recovery = reason;
    return null;
  };
  if (entries.length !== 1) return fail('multiple_entries');
  const [entry] = entries;
  const text = entry.answer.trim();
  if (text.length > 800 || unsafeFormat(text) || completedAction.test(text)) return fail('unsafe_entry');
  if (!meetsPurpose(text, purpose)) return fail('missing_steps');
  const labels = [entry.question, ...(entry.aliases || [])];
  if (intent !== 'knowledge' && !labels.some(label => classify(label)?.intent === intent)) return fail('topic_unverified');
  const value = words(text);
  if ((intent === 'group_booking' && /\bindividual\b/.test(value))
    || (intent === 'booking' && /\bgroup\b/.test(value))) return fail('wrong_booking_type');
  const facts = tokens(text);
  const subject = tokens(labels.join(' ')).filter(token => anchors.test(token) || subjects.test(token));
  const action = facts.some(token => procedure.test(token) || token === 'use');
  // The brand is a filler token for matching. A brand-only overview title
  // therefore needs an independent subject check on the approved description.
  const overview = intent === 'general_fitpod' && /\bfitpod\b/i.test(text)
    && /\b(?:fitness|gym|workout)\b/i.test(text) && /\b(?:facility|platform|pod|service|center|centre)\b/.test(value);
  const linked = overview || facts.some(token => subject.includes(token));
  if (intent === 'knowledge' && !tokens(entry.question).some(token => facts.includes(token))) return fail('unrelated_answer');
  const otherTopic = classify(text)?.intent;
  const booking = ['booking', 'group_booking'].includes(intent);
  if (otherTopic && otherTopic !== intent && !linked) return fail('unrelated_answer');
  if (intent === 'group_booking' && !/\b(?:group|friend|invite|participant)\b/.test(value)) return fail('missing_group_context');
  const facility = intent === 'facilities' && facts.some(token => /^(?:gym|facility|equipment|locker|shower|parking|pool|sauna|wifi)$/.test(token));
  const workflow = booking && action && /\b(?:pod|slot|booking|invite|reservation|session)\b/.test(value);
  if (facts.length < 2 || /^(?:see help|contact support)\b/i.test(text)
    || (!linked && !workflow && !facility && intent !== 'knowledge' && otherTopic !== intent)
    || (!action && !/\b(?:can|may|must|is|are|offer|provide|include|available|allowed|supported|eligible|require)\w*\b/i.test(text)
      && !facility && intent !== 'knowledge')) {
    return fail('insufficient_answer');
  }
  if (trace) trace.recovery = 'direct_knowledge';
  return text;
};

module.exports = { evidenceFor, groundedAnswer, directAnswer, hasReference };
