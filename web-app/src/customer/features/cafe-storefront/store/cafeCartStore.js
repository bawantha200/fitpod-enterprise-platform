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
  if (!data.orderId && !(Date.parse(data.pickupAt) > Date.now())) {
    delete data.paymentReference;
    delete data.pickupAt;
    delete data.checkoutKey;
  }
  return data;
}
let draft = {};
let scope;
let writes = Promise.resolve();
function publish() {
  listeners.forEach(listener => listener());
}
function save(fields = {}) {
  if (!scope) return Promise.reject(new Error('Session unavailable'));
  draft = project({...draft,...fields,lines});
  const value = JSON.stringify(draft);
  const key = scope;
  writes = writes.catch(() => {}).then(() => storage.setItem(key,value));
  return writes;
}
function remember(fields) {
  save(fields).catch(() => {});
}
function reset() {
  draft = {};
  lines = [];
  scope = null;
  publish();
}

const storage = {
  setItem(key,value) {
    if (key !== currentKey()) throw new Error('Session changed');
    localStorage.setItem(key,value);
  },
};
function currentKey() {
  try {
    const id = JSON.parse(localStorage.getItem('fitpod_user'))?.id;
    return id ? 'fitpod.cafe.' + id : null;
  } catch { return null; }
}
function sync() {
  const key = currentKey();
  if (key === scope) return;
  scope = key;
  try { draft = project(key && JSON.parse(localStorage.getItem(key))); }
  catch { draft = {}; }
  lines = draft.lines || [];
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === 'fitpod_user' || event.key === null) { sync(); publish(); }
  });
  window.addEventListener('fitpod-cafe-logout', () => {
    try { if (scope) localStorage.removeItem(scope); } finally { reset(); }
  });
}
sync();
/** Replaces the cart and tells every subscriber, but only if it really changed. */
function update(newLines) {
  if (newLines === lines) return;
  lines = newLines;
  draft = lines.length ? {pickupAt:draft.pickupAt, paymentMethod:draft.paymentMethod, promoCode:draft.promoCode} : {};
  remember({});
  listeners.forEach((listener) => listener());
}

export const cafeCartStore = {
  getSnapshot: () => { sync(); return lines; },
  draft: () => { sync(); return draft; },
  save, remember,

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  addItem: (item, quantity = 1) => { sync(); update(addToLines(lines, item, quantity)); },
  /** +1 or -1. Going below 1 removes the line. */
  changeQuantity: (menuItemId, change) => update(changeLineQuantity(lines, menuItemId, change)),
  removeItem: (menuItemId) => update(removeLine(lines, menuItemId)),
  clear: () => update(lines.length === 0 ? lines : []),
};
