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
let draft = {};
// A second screen must not edit this cart while creation is awaiting a response.
let submittingLines;
let scope;
let writes = Promise.resolve();
function publish() {
  listeners.forEach(listener => listener());
}
let baseline;
let revision = 0;
let recovery = null;
function blockStorage(problem) {
  if (recovery?.problem === problem) return;
  recovery = {...recovery,scope,problem};
  // sync() can run inside a React snapshot read. Notify outside the render.
  Promise.resolve().then(publish);
}
function readCurrent(owner) {
  let raw;
  try {
    raw = localStorage.getItem(owner);
    const saved = readCart(raw);
    return {raw,saved};
  } catch (error) {
    blockStorage(raw === undefined ? 'unavailable' : 'malformed');
    throw error;
  }
}
function setRecovery(failed = false) {
  if (recovery?.problem) {
    recovery = {...recovery,checkoutKey:draft.checkoutKey,failed};
    publish();
    return;
  }
  recovery = draft.unresolved ? { scope, checkoutKey:draft.checkoutKey, failed } : null;
  publish();
}
function load(raw) {
  const restored = readCart(raw);
  baseline = raw;
  revision++;
  draft = restored;
  lines = draft.lines || [];
  recovery = draft.unresolved ? { scope, checkoutKey:draft.checkoutKey, failed:false } : null;
}
function coordinate(owner, options, work, logout = false) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) throw new Error('Checkout coordination unavailable');
  return locks.request(owner, options, lock => {
    if (!lock) return null;
    if (!logout && (owner !== scope || owner !== currentKey())) throw new Error('Customer changed');
    return work();
  });
}
// Called only under this customer's exclusive Web Lock. An event may still be queued.
function validate(owner, version) {
  if (recovery?.problem) throw new Error('Storage unavailable');
  const {raw} = readCurrent(owner);
  if (version !== revision) throw new Error('Cart changed');
  if (raw !== baseline) {
    if (raw === null && baseline != null) blockStorage('changed');
    else if (!recovery?.failed) {
      load(raw);
      publish();
    }
    throw new Error('Cart changed in another tab');
  }
}
function persist(owner, version, value) {
  validate(owner,version);
  try {
    localStorage.setItem(owner,value);
    baseline = value;
  } catch (error) {
    if (!submittingLines && !draft.unresolved) blockStorage('unavailable');
    throw error;
  }
}
function save(fields = {}) {
  sync();
  if (draft.unresolved || submittingLines === lines) return Promise.resolve();
  if (!scope || recovery?.problem || baseline === undefined) return Promise.reject(new Error('Session unavailable'));
  draft = project({...draft,...fields,lines});
  const owner = scope;
  const version = revision;
  const value = JSON.stringify(draft);
  if (draft.unresolved) setRecovery();
  const pending = recovery;
  writes = writes.catch(() => {}).then(() =>
    coordinate(owner,{},() => persist(owner,version,value))
  ).catch(error => {
    if (pending && recovery === pending) setRecovery(true);
    throw error;
  });
  return writes;
}
function remember(fields) {
  save(fields).catch(() => {});
}
function reset() {
  recovery = null;
  revision++;
  draft = {};
  lines = [];
  scope = null;
  publish();
}

function currentKey() {
  try {
    const id = JSON.parse(localStorage.getItem('fitpod_user'))?.id;
    return id ? 'fitpod.cafe.' + id : null;
  } catch { return undefined; }
}
function sync() {
  const key = currentKey();
  // A read failure is not a logout. Writes still require a verified owner.
  if (key === undefined) {
    if (!submittingLines && !recovery?.failed) blockStorage('unavailable');
    return;
  }
  if (key === scope) {
    if (scope && !recovery?.problem && !submittingLines) {
      let raw;
      try {
        raw = localStorage.getItem(scope);
        if (raw !== baseline) {
          if (raw === null && baseline != null) blockStorage('changed');
          else readCart(raw);
        }
      } catch {
        blockStorage(raw === undefined ? 'unavailable' : 'malformed');
      }
    }
    return;
  }
  scope = key;
  let raw;
  try {
    raw = key ? localStorage.getItem(key) : null;
    load(raw);
  } catch {
    load(null);
    baseline = undefined;
    recovery = {scope, problem:raw === undefined ? 'unavailable' : 'malformed'};
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === scope && currentKey() !== scope) { sync(); publish(); return; }
    if (scope && (event.key === scope || event.key === null) && currentKey() === scope) {
      try {
        const {raw,saved} = readCurrent(scope);
        if (raw === null && baseline != null) blockStorage('changed');
        else if (!recovery?.problem && !recovery?.failed && raw !== baseline &&
            (saved.unresolved || draft.unresolved)) {
          load(raw);
          publish();
        }
      } catch { return; } // readCurrent already published the failure.
    }
    if (event.key === 'fitpod_user' || event.key === null) { sync(); publish(); }
  });
  window.addEventListener('fitpod-cafe-logout', async () => {
    // Auth dispatches before clearing the session. Never follow a later login.
    const owner = scope;
    const expected = baseline;
    const identity = currentKey();
    reset();
    if (!owner || expected === undefined || (identity && identity !== owner)) return;
    try {
      await coordinate(owner,{},() => {
        if (localStorage.getItem(owner) !== expected) return;
        const marker = logoutRecord(expected);
        if (marker) localStorage.setItem(owner,marker);
        else localStorage.removeItem(owner);
      },true);
    } catch {
      // Unreadable or uncoordinated storage must be left intact.
    }
  });
}
sync();
/** Replaces the cart and tells every subscriber, but only if it really changed. */
function update(newLines) {
  if (recovery?.problem || draft.unresolved || submittingLines === lines) return;
  if (newLines === lines) return;
  lines = newLines;
  draft = lines.length ? {pickupAt:draft.pickupAt, paymentMethod:draft.paymentMethod, promoCode:draft.promoCode} : {};
  remember({});
  listeners.forEach((listener) => listener());
}

export const cafeCartStore = {
  validQuote: (order,items,method,pickupAt) => validCafeQuote(order,items,method,pickupAt,scope),
  retryRestore() {
    if (!recovery?.problem) return;
    const owner = currentKey();
    if (!owner || submittingLines) return;
    if (owner !== scope) {
      sync();
      publish();
      return;
    }
    try {
      const {raw,saved} = readCurrent(owner);
      if (baseline === undefined || saved.unresolved) {
        if (draft.unresolved && saved.checkoutKey !== draft.checkoutKey) return;
        load(raw);
      } else if (raw === baseline && !draft.unresolved) {
        recovery = null;
      } else {
        blockStorage('changed');
        return;
      }
      publish();
    } catch { /* The dedicated storage warning stays visible. */ }
  },
  async beginSubmission(key) {
    sync();
    if (!key || !scope || recovery?.problem || draft.unresolved || draft.orderId || submittingLines || draft.checkoutKey !== key) return null;
    const snapshot = lines;
    const owner = scope;
    const version = revision;
    submittingLines = snapshot;
    // Hand the caller a completion callback. Keep the lock until the order ID
    // or conflict marker has been written, including across the network await.
    let ready;
    const acquired = new Promise(resolve => { ready = resolve; });
    let finish;
    const result = new Promise(resolve => { finish = resolve; });
    const task = Promise.resolve().then(() => coordinate(owner,{ifAvailable:true},async () => {
      validate(owner,version);
      if (snapshot !== lines || draft.checkoutKey !== key || draft.unresolved) return;
      // Persist before the API call. Even losing this entire tab leaves a locked cart.
      const marker = JSON.stringify(completedDraft(null,key));
      try {
        persist(owner,version,marker);
        if (readCurrent(owner).raw !== marker || currentKey() !== owner) {
          throw new Error('Cannot confirm saved checkout');
        }
      } catch (error) {
        draft = completedDraft(null,key);
        setRecovery(true);
        throw error;
      }
      ready(fields => { finish(fields); return task; });
      const fields = await result;
      if (scope !== owner || snapshot !== lines) throw new Error('Cart changed');
      draft = completedDraft(fields,key);
      try {
        if (currentKey() !== owner) throw new Error('Cannot verify cart owner');
        persist(owner,version,JSON.stringify(draft));
      } catch (error) {
        draft = completedDraft(null,key);
        setRecovery(true);
        throw error;
      }
      if (draft.unresolved) setRecovery();
    })).finally(() => {
      if (submittingLines === snapshot) submittingLines = undefined;
    });
    task.then(() => ready(null), () => ready(null));
    return acquired;
  },
  async withCurrentQuote(snapshot, quote, handoff) {
    sync();
    const owner = scope;
    const version = revision;
    const key = draft.checkoutKey;
    const {id, paymentReference} = quote;
    if (!owner || recovery?.problem || !key || !id || snapshot !== lines || draft.unresolved) return false;
    return coordinate(owner,{ifAvailable:true},async () => {
      // Invoke the boundary in the same turn as the final ownership checks.
      const guarded = async run => {
        validate(owner,version);
        const saved = readCart(baseline);
        if (currentKey() !== owner ||
            scope !== owner || snapshot !== lines || submittingLines ||
            [draft,saved].some(cart => cart.unresolved || cart.checkoutKey !== key ||
              cart.orderId !== id || (cart.paymentReference ?? null) !== (paymentReference ?? null))) {
          throw new Error('Stale checkout');
        }
        return run();
      };
      await guarded(() => handoff(guarded));
      return true;
    });
  },
  unresolvedKey: () => cafeCartStore.draft().unresolved ? draft.checkoutKey : null,
  recovery: () => { sync(); return recovery; },
  async discardUnresolved(expected) {
    sync();
    if (recovery?.problem || !expected || expected !== recovery || !expected.scope || !expected.checkoutKey) return;
    const owner = scope;
    const version = revision;
    try {
      const result = await coordinate(owner,{ifAvailable:true},() => {
        if (expected !== recovery || expected.scope !== scope || expected.checkoutKey !== draft.checkoutKey) return;
        persist(owner,version,JSON.stringify({lines:[]}));
        load(baseline);
        publish();
        return 'discarded';
      });
      if (result === null && expected === recovery) {
        recovery = {...expected,busy:true};
        publish();
        return 'busy';
      }
      return result;
    } catch {
      if (expected === recovery) setRecovery(true);
    }
  },
  getSnapshot: () => { sync(); return lines; },
  draft: () => { sync(); return draft; },
  save, remember,

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  addItem: (item, quantity = 1) => { sync(); update(addToLines(lines, item, quantity)); },
  /** +1 or -1. Going below 1 removes the line. */
  changeQuantity: (menuItemId, change) => { sync(); update(changeLineQuantity(lines, menuItemId, change)); },
  removeItem: (menuItemId) => { sync(); update(removeLine(lines, menuItemId)); },
  clear: () => { sync(); update(lines.length === 0 ? lines : []); },
};
