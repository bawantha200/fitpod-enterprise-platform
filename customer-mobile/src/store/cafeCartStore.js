import storage from '@react-native-async-storage/async-storage';
import { addToLines, changeLineQuantity, removeLine } from '../models/cafeCart';

let lines = []; // the cart; replaced (never edited) on every change
const listeners = new Set();

// Only display estimates until the authenticated order API returns a quote.
function project(raw) {
  const lines = Array.isArray(raw?.lines) ? raw.lines.flatMap(item => {
    if (!item || typeof item.menuItemId !== 'string' || typeof item.name !== 'string' ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20 ||
        !Number.isFinite(item.unitPrice) || item.unitPrice < 0) return [];
    const {menuItemId,name,unitPrice,quantity} = item;
    return [{menuItemId,name,unitPrice,quantity}];
  }) : [];
  const data = {lines};
  for (const field of ['pickupAt','paymentMethod','promoCode','checkoutKey','orderId','paymentReference']) {
    if (typeof raw?.[field] === 'string' && raw[field].length <= 150) data[field] = raw[field];
  }
  if (!['online','wallet'].includes(data.paymentMethod)) delete data.paymentMethod;
  if (raw?.unresolved === true && data.checkoutKey) data.unresolved = true;
  // Only a freshly prepared draft is known to precede the durable submission marker.
  if (data.checkoutKey && !data.orderId && !data.unresolved) data.prepared = true;
  if (!data.unresolved && !data.orderId && !(Date.parse(data.pickupAt) > Date.now())) {
    delete data.prepared;
    delete data.paymentReference;
    delete data.pickupAt;
    delete data.checkoutKey;
  }
  return data;
}
function readCart(raw) {
  if (raw === null) return {};
  const record = JSON.parse(raw);
  if (!record || !Array.isArray(record.lines) ||
      (record.unresolved !== undefined && typeof record.unresolved !== 'boolean') ||
      (record.checkoutKey !== undefined && (typeof record.checkoutKey !== 'string' ||
        !record.checkoutKey.trim() || record.checkoutKey.length > 150 ||
        (!record.orderId && !/^[a-zA-Z0-9_-]{16,80}$/.test(record.checkoutKey)))) ||
      (record.unresolved && !record.checkoutKey) ||
      (record.orderId !== undefined && (typeof record.orderId !== 'string' || !record.orderId.trim() || record.orderId.length > 150))) {
    throw new Error('Unreadable checkout');
  }
  // Older clients saved a key without recording whether the request was sent.
  // Lock that key before pickup expiry can remove it.
  if (record.checkoutKey && !record.orderId && record.prepared !== true) record.unresolved = true;
  const restored = project(record);
  if (restored.lines.length !== record.lines.length) throw new Error('Unreadable cart');
  return restored;
}

// Match createOrder: aggregate decimal units first, then require an exact
// customer subtotal in cents. Never round individual lines or use cart prices.
function validAmounts(order) {
  const {subtotal,discount,total,items} = order;
  const money = [subtotal,discount,total];
  if (!money.every(n => Number.isFinite(n) && n >= 0 && n < 100000000 &&
      /^\d+(?:\.\d{1,2})?$/.test(String(n))) || total === 0) return false;
  const prices = [];
  let scale = 2;
  for (const item of items) {
    if (!Number.isSafeInteger(item?.quantity) || item.quantity < 1 || item.quantity > 20 ||
        !Number.isFinite(item.unitPrice) || item.unitPrice < 0) return false;
    const match = /^(\d+)(?:\.(\d+))?(?:e-(\d+))?$/.exec(String(item.unitPrice));
    if (!match) return false;
    const fraction = match[2] || '';
    const digits = fraction.length + Number(match[3] || 0);
    scale = Math.max(scale,digits);
    prices.push({digits,units:BigInt(match[1] + fraction) * BigInt(item.quantity)});
  }
  const sum = prices.reduce((acc,line) => acc + line.units * 10n ** BigInt(scale - line.digits),0n);
  const [before,off,after] = money.map(value => {
    const [whole,fraction = ''] = String(value).split('.');
    return BigInt(whole + fraction.padEnd(scale,'0'));
  });
  return sum === before && before - off === after;
}

// Customer orders use the backend's mobile source on both clients.
function validCafeQuote(order, items, method, pickupAt, owner) {
  if (!order || typeof order.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(order.id) ||
      !['pending','accepted','preparing','ready','completed','rejected','cancelled'].includes(order.status) ||
      !['PENDING','FAILED','PAID','REFUNDED','CANCELLED','EXPIRED'].includes(order.paymentStatus) ||
      (owner && order.customerId != null && owner !== 'fitpod.cafe.' + order.customerId) ||
      order.source !== 'mobile' || typeof order.orderNumber !== 'string' || !order.orderNumber.trim() ||
      !['wallet','online'].includes(method) || order.paymentMethod !== method ||
      (pickupAt && Date.parse(order.pickupAt) !== Date.parse(pickupAt)) ||
      !Array.isArray(order.items) || !items.length || order.items.length !== items.length || !validAmounts(order)) return false;
  return items.every(line => order.items.some(item => item?.menuItemId === line.menuItemId &&
    item.quantity === line.quantity));
}

function logoutRecord(raw) {
  const saved = readCart(raw);
  return saved.unresolved
    ? JSON.stringify({lines:[],checkoutKey:saved.checkoutKey,unresolved:true})
    : null;
}

// Only a validated order or a known pre-creation rejection may remove the marker.
function completedDraft(fields, key) {
  const confirmed = fields?.checkoutKey === key && fields.orderId === fields.order?.id &&
    validCafeQuote(fields.order,lines,draft.paymentMethod,draft.pickupAt,scope);
  return project({...draft, lines, checkoutKey:key,
    ...(confirmed ? {orderId:fields.orderId,paymentReference:fields.order.paymentReference} : {}),
    unresolved:!confirmed && !(fields?.rejectedBeforeCreation === true && !fields.order && !fields.orderId)});
}
let restoration = 'idle';
let problem;
let persistence = 'healthy';
let conflictingKey;
let baseline;
const available = () => restoration === 'ready' && persistence === 'healthy';
let generation = 0;
let draft = {};
// A second screen must not edit this cart while creation is awaiting a response.
let submittingLines;
let scope;
let recovery = null;
function setRecovery(failed = false) {
  recovery = draft.unresolved ? {scope,checkoutKey:draft.checkoutKey,failed} : null;
  publish();
}
let writes = Promise.resolve();
function publish() {
  listeners.forEach(listener => listener());
}
function save(fields = {}) {
  if (!available()) return Promise.reject(new Error('Cart unavailable'));
  if (draft.unresolved || submittingLines === lines) return Promise.resolve();
  if (!scope) return Promise.reject(new Error('Session unavailable'));
  draft = project({...draft,...fields,lines});
  if (draft.unresolved) setRecovery();
  const pending = recovery;
  const value = JSON.stringify(draft);
  const key = scope;
  const version = generation;
  writes = writes.catch(() => {}).then(async () => {
    if (version !== generation) return;
    if (!available()) throw new Error('Cart unavailable');
    const raw = await storage.getItem(key);
    if (version !== generation) return;
    if (raw !== baseline) {
      const saved = readCart(raw);
      if (saved.unresolved) conflictingKey = saved.checkoutKey;
      throw new Error('Saved cart changed');
    }
    await storage.setItem(key,value);
    if (await storage.getItem(key) !== value) throw new Error('Cart save unverified');
    if (version === generation) baseline = value;
  }).catch(error => {
    if (version === generation) {
      persistence = 'failed';
      if (pending && recovery === pending) setRecovery(true);
      else publish();
    }
    throw error;
  });
  return writes;
}
function remember(fields) {
  save(fields).catch(() => {});
}
function reset() {
  generation++;
  restoration = 'idle';
  problem = undefined;
  persistence = 'healthy';
  conflictingKey = undefined;
  baseline = undefined;
  recovery = null;
  draft = {};
  lines = [];
  scope = null;
  publish();
}

async function restore(id) {
  const key = id ? 'fitpod.cafe.' + id : null;
  if (key && key === scope && (persistence !== 'healthy' || recovery || submittingLines === lines)) return;
  reset();
  if (key) await readScope(key);
}
async function readScope(key) {
  const attempt = ++generation;
  scope = key;
  restoration = 'loading';
  publish();
  await writes.catch(() => {});
  let raw;
  try {
    raw = await storage.getItem(key);
    if (scope !== key || generation !== attempt) return;
    draft = readCart(raw);
    baseline = raw;
    problem = undefined;
    persistence = 'healthy';
    lines = draft.lines || [];
    restoration = 'ready';
    setRecovery();
  } catch {
    if (scope !== key || generation !== attempt) return;
    problem = raw === undefined ? 'unavailable' : 'malformed';
    restoration = 'failed';
    publish();
  }
}
async function forget() {
  const key = scope;
  reset();
  if (!key) return;
  writes = writes.catch(() => {}).then(async () => {
    const raw = await storage.getItem(key);
    const marker = logoutRecord(raw);
    if (marker) await storage.setItem(key,marker);
    else await storage.removeItem(key);
  });
  await writes.catch(() => {}); // Leave an unreadable record untouched.
}

async function retrySave() {
  if (persistence !== 'failed' || !scope || restoration !== 'ready') return;
  const owner = scope;
  const version = generation;
  persistence = 'retrying';
  publish();
  writes = writes.catch(() => {}).then(async () => {
    const raw = await storage.getItem(owner);
    if (version !== generation) return;
    const saved = readCart(raw);
    const value = JSON.stringify(draft);
    if (saved.unresolved || raw === null || (raw !== baseline && raw !== value)) {
      // Keep the customer's edits in memory. A different durable cart cannot
      // establish that these edits were saved or that checkout is safe.
      if (saved.unresolved) conflictingKey = saved.checkoutKey;
      throw new Error('Saved cart changed');
    }
    if (conflictingKey) throw new Error('Check My Orders');
    if (raw !== value) await storage.setItem(owner,value);
    if (await storage.getItem(owner) !== value) throw new Error('Cart save unverified');
    if (version !== generation) return;
    baseline = value;
    persistence = 'healthy';
    setRecovery();
  }).catch(() => {
    if (version !== generation) return;
    persistence = 'failed';
    publish();
  });
  return writes;
}
/** Replaces the cart and tells every subscriber, but only if it really changed. */
function update(newLines) {
  if (!available()) return;
  if (draft.unresolved || submittingLines === lines) return;
  if (newLines === lines) return;
  lines = newLines;
  draft = lines.length ? {pickupAt:draft.pickupAt, paymentMethod:draft.paymentMethod, promoCode:draft.promoCode} : {};
  remember({});
  listeners.forEach((listener) => listener());
}

export const cafeCartStore = {
  validQuote: (order,items,method,pickupAt) => validCafeQuote(order,items,method,pickupAt,scope),
  restoration: () => restoration,
  availability: () => restoration === 'failed' ? problem || 'unavailable'
    : persistence === 'failed' ? 'unsaved' : persistence === 'retrying' ? 'loading' : restoration,
  retrySave,
  retryRestore: () => {
    if (scope && restoration === 'failed') return readScope(scope);
  },
  async beginSubmission(key) {
    if (!scope || !available() || !key || draft.unresolved || draft.orderId ||
        submittingLines === lines || draft.checkoutKey !== key) return null;
    const snapshot = lines;
    const owner = scope;
    submittingLines = snapshot;
    const marker = JSON.stringify(completedDraft(null,key));
    writes = writes.then(async () => {
      if (await storage.getItem(owner) !== baseline || owner !== scope || snapshot !== lines) {
        throw new Error('Saved cart changed');
      }
      await storage.setItem(owner,marker);
      if (await storage.getItem(owner) !== marker) throw new Error('Cannot confirm saved checkout');
    });
    try {
      await writes;
    } catch (error) {
      if (submittingLines === snapshot) submittingLines = undefined;
      if (scope === owner && snapshot === lines) {
        restoration = 'failed';
        publish();
      }
      throw error;
    }
    if (owner !== scope || snapshot !== lines) return null;
    let finished = false;
    return async fields => {
      if (finished || owner !== scope || snapshot !== lines) return;
      finished = true;
      draft = completedDraft(fields,key);
      const value = JSON.stringify(draft);
      if (draft.unresolved) setRecovery();
      writes = writes.then(() => storage.setItem(owner,value));
      try {
        await writes;
        if (owner === scope && snapshot === lines) baseline = value;
      } catch (error) {
        if (owner === scope && snapshot === lines) {
          draft = completedDraft(null,key);
          setRecovery(true);
        }
        throw error;
      } finally {
        if (submittingLines === snapshot) submittingLines = undefined;
      }
    };
  },
  async withCurrentQuote(snapshot, quote, handoff) {
    await writes;
    const owner = scope;
    const version = generation;
    const key = draft.checkoutKey;
    const {id, paymentReference} = quote;
    if (!owner || !key || !id || snapshot !== lines || draft.unresolved) return false;
    // Invoke the boundary in the same turn as the final ownership checks.
    const guarded = async run => {
      const raw = await storage.getItem(owner);
      const saved = readCart(raw);
      if (!available() || raw !== baseline || version !== generation ||
          scope !== owner || snapshot !== lines || submittingLines ||
          [draft,saved].some(cart => cart.unresolved || cart.checkoutKey !== key ||
            cart.orderId !== id || (cart.paymentReference ?? null) !== (paymentReference ?? null))) {
        throw new Error('Stale checkout');
      }
      return run();
    };
    await guarded(() => handoff(guarded));
    return true;
  },
  unresolvedKey: () => draft.unresolved ? draft.checkoutKey : conflictingKey ?? null,
  recovery: () => recovery,
  async discardUnresolved(expected) {
    if (!expected || expected !== recovery || !expected.scope || !expected.checkoutKey) return;
    writes = writes.catch(() => {}).then(async () => {
      if (expected !== recovery || expected.scope !== scope || expected.checkoutKey !== draft.checkoutKey) return;
      await storage.setItem(expected.scope,JSON.stringify({lines:[]}));
      if (expected !== recovery || expected.scope !== scope) return;
      baseline = JSON.stringify({lines:[]});
      draft = {};
      lines = [];
      setRecovery();
    }).catch(() => {
      if (expected === recovery) setRecovery(true);
    });
    return writes;
  },
  getSnapshot: () => { return lines; },
  draft: () => { return draft; },
  save, remember, restore, forget,

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  addItem: (item, quantity = 1) => { update(addToLines(lines, item, quantity)); },
  /** +1 or -1. Going below 1 removes the line. */
  changeQuantity: (menuItemId, change) => update(changeLineQuantity(lines, menuItemId, change)),
  removeItem: (menuItemId) => update(removeLine(lines, menuItemId)),
  clear: () => update(lines.length === 0 ? lines : []),
};
