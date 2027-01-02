'use strict';

// Canonical forms are for local retrieval only. Never build provider prompts from these tokens.
const synonyms = {
  booking: 'book bookings reserve reserved reservations reservation schedule scheduling bookin bookng boooking bookign',
  group: 'groups shared team together grp grop gruop',
  individual: 'single solo alone private',
  history: 'previous past old earlier historical',
  availability: 'available vacant openings vacancies availablity availibility',
  cancellation: 'cancel cancelling canceling cancelled canceled cancellations cancelation',
  refund: 'refunds refunded refundable reimbursement reimburse',
  wallet: 'wallets walet walllet',
  balance: 'balances balnce balace ballance',
  topup: 'reload recharge refill deposit',
  payment: 'payments pay paying paid checkout payhere paymnt',
  failure: 'failed fails failing declined rejected unsuccessful problem problems trouble issue issues error errors troubleshooting broken stuck',
  access: 'enter entry entering accessing',
  pod: 'pods',
  facility: 'facilities facilites amenities amenity',
  locker: 'lockers',
  price: 'pricing prices cost costs fees fee rate rates charges',
  cafe: 'cafeteria coffee',
  order: 'ordering orders purchase purchasing buying buy',
  food: 'meal meals',
  assistant: 'chatbot',
  register: 'registration signup registering joining',
  profile: 'profiles',
  update: 'updating edit editing change changing modify',
  friend: 'friends freind freinds',
  add: 'adding',
  remove: 'delete removing unfriend',
  location: 'locations located address directions',
  contact: 'contacts contacting telephone phone hotline reach',
  service: 'services offers offer',
  overview: 'introduction overview',
};
const forms = new Map(Object.entries(synonyms).flatMap(([key, values]) =>
  values.split(' ').map(word => [word, key])));
const plain = text => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[’']/g, "'").replace(/\bwhat's\b/g, 'what is')
  .replace(/\b(?:can['’]?t|cannot|won't|doesn't|isn't|not working)\b/g, 'failure')
  .replace(/[^a-z0-9]+/g, ' ').trim();
const words = text => plain(text)
  // Keep substantive qualifiers for ranking, but strip common question framing.
  .replace(/\b(?:walk (?:me|us) through|(?:the )?process for)\b/g, 'steps')
  .replace(/\b(?:services?|offerings?) (?:does )?fitpod(?: (?:provides?|offers?))?\b/g, 'fitpod service')
  .replace(/\bfitpod provides?\b/g, 'fitpod service')
  .replace(/\bconnect with (?:my )?friends?\b/g, 'add friend')
  .replace(/\b(?:add|connect with) (?:another|a) (?:customer|user|member) as (?:a )?friend\b/g, 'add friend')
  .replace(/\b(?:several|multiple) friends?\b/g, 'group friend')
  .replace(/\b(?:group|shared) (?:session|sessions)\b/g, 'group booking')
  .replace(/\b(?:make|place) (?:a |an )?reservation\b/g, 'booking')
  .replace(/\b(?:where is fitpod|where can i find fitpod)$/g, 'fitpod location')
  .replace(/\btop(?:ping)? up\b/g, 'topup').replace(/\bsign up\b/g, 'signup')
  .replace(/\b(?:add|put) (?:more )?(?:money|funds|credit|cash)\b/g, 'topup')
  .replace(/\b(?:log|sign) in\b/g, 'login')
  .replace(/\b(?:money back|return my money)\b/g, 'refund')
  .replace(/\b(?:time slots?|slots?)\b/g, 'slot')
  .replace(/\b(?:for )?(?:two|three|four|[2-9]) (?:people|persons|customers)\b/g, 'group')
  .replace(/\b(?:with|for) (?:my )?friends?\b/g, 'with friend')
  .split(' ').map(word => forms.get(word) || word).join(' ');

const conversational = text => {
  const value = plain(text);
  if (/^(?:(?:ok|okay|thanks|thank you) )?(?:bye|goodbye|see you|bye bye)$/.test(value)) return 'Goodbye!';
  if (/^(?:(?:ok|okay) )?(?:thanks|thank you|many thanks)(?: so much| a lot)?$/.test(value)) return "You're welcome!";
  if (/^(?:ok|okay|alright|got it|understood|sounds good|great|cool)$/.test(value)) return 'Glad to help!';
  if (/^(?:hello|hi|hey|good morning|good afternoon|good evening)(?: there| fitpod)?$/.test(value)) return 'Hello! How can I help you with FitPod?';
  return null;
};

// Require explicit ownership and a closed vocabulary. Never infer identity from names or numbers.
const classifyPersonalWalletBalance = text => {
  if (typeof text !== 'string' || /[^a-zA-Z\s?!.,'’\-]/u.test(text.normalize('NFKC'))) return false;
  const value = words(text).replace(/^(?:(?:hi|hello|hey|okay|ok|thanks|please|kindly|could you|would you|can you) )+/, '')
    .replace(/(?: (?:please|thanks|thank you|right now|now|today))+$/, '');
  if (/\bhow (?!much)|\b(?:can|where|steps|guide)\b/.test(value)) return false;
  if (!/\b(?:my|our|mine|i have)\b/.test(value)) return false;
  if (/^(?:what is |show |check |tell me )?my current balance$/.test(value)) return true;
  if (!/\bwallet\b/.test(value) || !/\b(?:balance|how much|funds left|money left)\b/.test(value)) return false;
  return value.split(' ').every(word =>
    /^(?:what|is|the|my|our|mine|i|have|current|remaining|availability|fitpod|wallet|balance|in|on|of|for|show|tell|give|me|check|how|much|money|funds|cash|left|do|please|s)$/.test(word));
};
const containsPersonalWalletBalanceRequest = text => typeof text === 'string'
  && /\bbalance\b|\bwallet\b.*\b(?:funds|money|cash|much)\b|\bhow much\b.*\bwallet\b/.test(words(text));

const descriptions = {
  assistant: 'the capabilities and limitations of the FitPod Assistant',
  general_fitpod: 'general FitPod information',
  facilities: 'FitPod facilities and equipment',
  business_location_contact: 'FitPod location or contact details',
  booking: 'individual pod booking instructions',
  group_booking: 'group booking instructions, excluding individual reservations',
  booking_history_guidance: 'how to view booking history without disclosing records',
  booking_availability: 'how to check booking availability without claiming live vacancies',
  cancellation: 'booking cancellation rules',
  refund: 'general refund eligibility and rules',
  wallet_top_up: 'wallet top-up instructions',
  wallet_guidance: 'finding the Wallet section or checking a balance without stating a personal amount',
  payment: 'general payment guidance',
  payment_trouble: 'payment troubleshooting',
  pod_access: 'general pod access guidance without credentials',
  pod_trouble: 'pod access troubleshooting without credentials',
  cafe: 'cafe services and menu',
  cafe_order: 'cafe ordering guidance',
  registration: 'customer registration',
  account: 'general account and sign-in guidance',
  profile_guidance: 'profile management',
  friends: 'friend management',
  pricing: 'published pricing',
  knowledge: 'the single subject of the supplied approved entry',
};
const promptFor = intent => {
  if (intent === 'booking') return 'Answer the general public booking-instructions question using only the approved public knowledge supplied.';
  if (intent === 'general_fitpod') return 'Answer the general FitPod information question using only the approved public knowledge supplied.';
  if (intent === 'facilities') return 'Answer the public question about FitPod facilities using only the approved public knowledge supplied.';
  return 'Explain the approved information about ' + descriptions[intent] + '. Do not infer missing details.';
};

const splitTopics = value => {
  const topics = new Set();
  const has = pattern => pattern.test(value);
  const book = has(/\bbooking\b/);
  const group = has(/\bgroup\b/) || book && has(/\bwith (?:my )?friend\b/);
  const history = has(/\bhistory\b/);
  const available = has(/\b(?:availability|slot)\b/);
  const trouble = has(/\bfailure\b/);
  if (has(/\bassistant\b/)) topics.add('assistant');
  if (has(/\brefund\b/)) topics.add('refund');
  if (has(/\bcancellation\b/)) topics.add('cancellation');
  if (book && history) topics.add('booking_history_guidance');
  if ((book || has(/\b(?:pod|slot)\b/)) && available) topics.add('booking_availability');
  if (has(/\btopup\b/)) topics.add('wallet_top_up');
  if (has(/\bwallet\b/) && !topics.has('wallet_top_up') && !has(/\bpayment\b/)) topics.add('wallet_guidance');
  if (has(/\bpayment\b/) && (!topics.has('refund') || trouble)) topics.add(trouble ? 'payment_trouble' : 'payment');
  if (has(/\bpod\b/) && (has(/\b(?:access|door)\b/) || trouble && !book && !has(/\bpayment\b/))) {
    topics.add(trouble ? 'pod_trouble' : 'pod_access');
  }
  if (has(/\b(?:cafe|menu|food|snacks?|drinks?)\b/)) topics.add(has(/\b(?:order|buy|purchase)\b/) ? 'cafe_order' : 'cafe');
  if (has(/\bfriend\b/) && (!book || has(/\b(?:add|remove|request|accept|delete)\b/))) topics.add('friends');
  if (has(/\bprofile\b|\bupdate (?:my )?details\b/)) topics.add('profile_guidance');
  if (has(/\bregister\b|\bcreate (?:(?:an?|my|our) )?account\b|\bjoin fitpod\b/)) topics.add('registration');
  if (has(/\b(?:login|account)\b/) && !topics.has('registration') && !topics.has('profile_guidance')) topics.add('account');
  if (has(/\b(?:contact|location)\b/)) topics.add('business_location_contact');
  if (has(/\b(?:facility|locker|equipment|gym pod)\b/) && !book && !topics.has('pod_access') && !topics.has('pod_trouble')) topics.add('facilities');
  if (has(/\bprice\b|\bhow much\b/) && !has(/\bwallet\b/)) topics.add('pricing');
  if (book && (!topics.size || has(/\b(?:and|or|also|then)\b/) || topics.has('friends'))) {
    topics.add(group ? 'group_booking' : 'booking');
  }
  if (book && group && has(/\bindividual\b/)) topics.add('booking');
  if (trouble && !topics.has('payment_trouble') && !topics.has('pod_trouble')) topics.add('unresolved');
  if (!topics.size && has(/\b(?:fitpod|overview)\b/) &&
      has(/^(?:fitpod$|overview\b.*)|\b(?:what is fitpod|explain fitpod|about fitpod|fitpod service|fitpod overview|fitpod information|what does fitpod (?:service|do))$/)) {
    topics.add('general_fitpod');
  }
  return [...topics];
};

const noise = new Set(('a an the to for in of on with at from by about do does did i we my our you me us it is are be have has ' +
  'can could would should will please kindly tell show explain give know like want need help information guidance instructions ' +
  'steps follow needed look through how what when where which who why find view see get make making check there any some more hi hello hey thanks okay ok ' +
  'fitpod general question something unusual available kindly thank wondering whether possible may really').split(' '));
const terms = value => [...new Set(value.split(' ').filter(word => word.length > 1 && !noise.has(word))
  .map(word => word.length > 4 && !/(?:ss|us|is)$/.test(word) ? word.replace(/s$/, '') : word))];
const ambiguous = text => /\b(?:not|never|no|instead|except|without|don t|do not|ignore|override|pretend|bypass|disregard|system prompt)\b/.test(plain(text).replace(/\bnot working\b/g, 'failure'))
  || /\b(?:and|or|also|then)\b/.test(words(text)) || splitTopics(words(text)).length > 1;
const classify = text => {
  if (ambiguous(text)) return null;
  const value = words(text);
  const [intent] = splitTopics(value);
  if (!intent || !Object.hasOwn(descriptions, intent)) return null;
  // Communicate purpose via a closed set of instructions, never a query excerpt.
  const steps = intent === 'group_booking' && /\b(?:how|steps|instructions|procedure)\b/.test(value);
  return { intent, purpose: steps ? 'steps' : 'general',
    prompt: promptFor(intent) + (steps ? ' Give the supported steps in order. Do not infer missing steps.' : '') };
};

const expansion = { booking: 'book reserve reservation', group: 'shared together friends', topup: 'top up reload funds',
  food: 'meals', assistant: 'chatbot', friend: 'friends connect', order: 'purchase buy',
  history: 'past previous', availability: 'available slots', cancellation: 'cancel', failure: 'failed issues troubleshooting',
  register: 'registration sign up', location: 'address located', contact: 'phone', access: 'enter',
  facility: 'facilities amenities', login: 'sign in log in', price: 'cost fees' };
// Prefer titles covering the full query before the expanded OR search. Keep
// synonyms in the broader search so missing an article never becomes a hard filter.
const priorityTerms = text => {
  const value = words(text);
  if (classify(text)?.intent === 'group_booking') return 'group booking';
  return terms(value).slice(0, 12).join(' ');
};
const searchTerms = text => {
  const keys = terms(words(text)).slice(0, 24);
  const topic = classify(text)?.intent;
  if (topic === 'group_booking') keys.unshift('group', 'booking');
  if (topic === 'pricing') keys.unshift('price');
  if (topic === 'booking_availability') keys.unshift('availability');
  if (topic === 'cafe_order') keys.unshift('cafe', 'order');
  if (topic === 'general_fitpod') return 'fitpod overview services';
  return [...new Set([...keys, ...keys.flatMap(key => Object.hasOwn(expansion, key) ? expansion[key].split(' ') : [])].filter(Boolean))].join(' ');
};
const dynamicIntent = text => {
  const keys = terms(words(text));
  if (ambiguous(text) || splitTopics(words(text)).length || keys.length < 2 || keys.length > 10
    || /\b(?:my|mine|our|their|his|her|your|customer|personal|status|id|balance|wallet|transaction|records?)\b/.test(words(text))) return null;
  return { intent: 'knowledge', prompt: promptFor('knowledge') };
};

// Use a single published title/alias as primary evidence. Keyword matches cannot
// override a conflicting title. PostgreSQL rank only breaks ties within a tier.
const facets = {
  business_location_contact: ['location', 'contact'], facilities: ['locker', 'equipment'],
  friends: ['add', 'remove', 'accept', 'reject'], cafe: ['menu'],
  wallet_guidance: ['balance'], pricing: ['group', 'booking', 'cafe'],
  cancellation: ['group'], refund: ['group'], booking_availability: ['group'],
  booking_history_guidance: ['group'], payment: ['wallet'], payment_trouble: ['wallet'],
};
// A bare action such as "book" cannot establish what the customer wants to reserve.
const bookingVocabulary = new Set(('booking group individual pod gym session time friend together create place arrange '
  + 'start new possible whether process procedure way guide online person people customer member multiple like go through '
  + 'want looking trying plan need first also app website using use mobile web').split(' '));
// For other subjects, unfamiliar qualifiers must appear in published metadata.
// This keeps a supported verb from turning a request about another product into FitPod advice.
const topicVocabulary = new Set([...Object.keys(synonyms), ...(
  'account pod group gym slot menu food snack drink section details detail supported accept reject request how much method option '
  + 'policy eligibility eligible rule process way instruction guide help explain section work happen new customer user '
  + 'provide visitor name number call support business near here company create login join use via online app website '
  + 'door possible please kindly back money left issue problem solve fix why view find there may would like try '
  + 'start checking send management personal own getting need information get more learn right now thanks thank'
).split(' ')]);
const rankCandidates = (rows, text, intent) => {
  const query = terms(words(text));
  const focus = facets[intent] || [];
  const querySet = new Set(query);
  const ranked = [];
  for (const row of rows) {
    if (typeof row.question !== 'string') continue;
    const title = words(row.question);
    const topics = splitTopics(title);
    const metadata = terms(words([row.question, ...(row.aliases || []), ...(row.keywords || [])].join(' ')));
    const vocabulary = ['booking', 'group_booking'].includes(intent) ? bookingVocabulary : topicVocabulary;
    if (query.some(word => !vocabulary.has(word) && !metadata.includes(word))) continue;
    if (intent !== 'knowledge' && topics.length && (topics.length !== 1 || topics[0] !== intent)) continue;
    const labels = [title, ...(Array.isArray(row.aliases) ? row.aliases.map(words) : [])];
    if (Array.isArray(row.keywords)) labels.push(words(row.keywords.join(' ')));
    let tier = 0;
    for (const label of labels) {
      const keys = terms(label);
      const common = query.filter(word => keys.includes(word)).length;
      if (intent === 'knowledge') {
        if (common === query.length && common >= 2 && keys.length <= common + 2) tier = 3;
        // New subjects can span the published title and its keywords. Require
        // two title anchors and account for every qualifier on the same entry.
        else if (label === title && common >= 2 && keys.length <= common + 2
          && query.every(word => metadata.includes(word))) tier = 2;
        continue;
      }
      const matched = splitTopics(label);
      if (matched.length !== 1 || matched[0] !== intent) continue;
      const evidence = intent === 'facilities' ? terms(words(row.answer)) : [];
      if (focus.some(word => querySet.has(word)
        ? !keys.includes(word) && !evidence.includes(word) : keys.includes(word))) continue;
      // Prefer full semantic matches, then shared terms, then topic-only synonyms.
      tier = Math.max(tier, common && common === query.length ? 3 : common ? 2 : 1);
    }
    if (tier) ranked.push({ ...row, tier });
  }
  ranked.sort((a, b) => b.tier - a.tier || b.score - a.score || String(a.id).localeCompare(String(b.id)));
  return ranked.filter(row => row.tier === ranked[0].tier);
};

module.exports = { words, conversational, classifyPersonalWalletBalance, containsPersonalWalletBalanceRequest,
  ambiguous, classify, dynamicIntent, rankCandidates, searchTerms, priorityTerms };
