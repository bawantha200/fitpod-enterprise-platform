import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createCafeStaffOrderApi } from '../services/cafeStaffOrderApi.js';
import * as recovery from '../services/walkInRecovery.js';
import { MAX_QUANTITY_PER_ITEM, calculateOrderTotal } from '../../../../shared/models/cafe/cafeOrder.js';

const staff = '11111111-1111-4111-8111-111111111111';
const categoryId = '22222222-2222-4222-8222-222222222222';
const createdAt = '2026-12-22T10:00:00.000Z';
const tea = { id: '33333333-3333-4333-8333-333333333333', name: 'Tea', sellingPrice: 20, isAvailable: true };
const coffee = { ...tea, id: '44444444-4444-4444-8444-444444444444', name: 'Coffee' };
const order = { id: '22879dea-c379-4c32-8c62-efcd3f837a50', orderNumber: '1042', source: 'walk_in', status: 'accepted',
  createdAt, customerId: null, statusHistory: [{ status: 'accepted', changedBy: staff, at: createdAt }],
  staffId: staff, customerName: 'Private guest', notes: 'Private note', promotion: {
    createdAt,
    promotionId: '66666666-6666-4666-8666-666666666666', name: 'Savings', promoCode: 'SAVE',
    redemptionState: 'redeemed', discountType: 'percentage', discountValue: 10,
    orderSubtotal: 20, eligibleSubtotal: 20, discountAmount: 2, finalTotal: 18,
  },
  subtotal: 20, discount: 2, total: 18, items: [{ menuItemId: tea.id, name: tea.name, categoryId, quantity: 1, unitPrice: 20 }] };
const source = readFileSync(new URL('./useWalkInOrderViewModel.js', import.meta.url), 'utf8');

function tabStorage() {
  const data = new Map();
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
}

let currentTab;
function browser(t) {
  currentTab = recovery.createWalkInTab();
  const records = new Map();
  const held = new Set();
  const locks = {
    async request(key, options, run) {
      assert.equal(options.ifAvailable, true);
      if (held.has(key)) return run(null);
      held.add(key);
      try { return await run({ name: key }); }
      finally { held.delete(key); }
    },
  };
  const changes = [];
  const storage = {
    changes,
    getItem: key => records.get(key) ?? null,
    setItem(key, value) {
      changes.push({ key, oldValue: this.getItem(key), newValue: value });
      records.set(key, value);
    },
    removeItem(key) {
      changes.push({ key, oldValue: this.getItem(key), newValue: null });
      records.delete(key);
    },
  };
  for (const [name, value] of Object.entries({
    localStorage: storage, sessionStorage: tabStorage(), navigator: { locks },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  }
  return records;
}

// Keep hook state between renders, but create a fresh instance for each page load.
function mount(request, id = staff, read = true, walkInTab = currentTab) {
  const permissions = ['cafe.orders.create_walk_in'];
  if (read) permissions.push('cafe.orders.read');
  let cursor;
  const slots = [];
  const listeners = new Map();
  const events = {
    addEventListener: (type, callback) => listeners.set(type, callback),
    removeEventListener(type, callback) {
      if (listeners.get(type) === callback) listeners.delete(type);
    },
  };
  function useState(initial) {
    const index = cursor++;
    if (index === slots.length) slots.push(typeof initial === 'function' ? initial() : initial);
    return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
  }
  const hook = runInNewContext(
    source.replace(/^import .*$/gm, '').replace(/^export (default )?/gm, '') + '\nuseWalkInOrderViewModel',
    {
      ...recovery, walkInTab, MAX_QUANTITY_PER_ITEM, calculateOrderTotal, useState,
      useStaffSession: () => ({ session: { id, permissions } }),
      useStaffCafeCatalogue: () => ({ categories: [], items: [tea, coffee] }),
      createCafeStaffOrderApi: (_, account) => createCafeStaffOrderApi(request, account),
      window: events,
      useRef: current => useState({ current })[0],
      useCallback: callback => callback, useMemo: compute => compute(),
      useLayoutEffect: (effect, deps) => {
        const index = cursor++;
        if (slots[index]?.deps.some((value, i) => value !== deps[i]) ?? true) {
          slots[index]?.cleanup();
          slots[index] = { deps, cleanup: effect() };
        }
      },
    },
  );
  const render = () => { cursor = 0; return hook(); };
  // Only changes recorded by the mock storage represent browser-delivered events.
  render.storageChanged = (change = localStorage.changes.at(-1)) =>
    listeners.get('storage')?.({ storageArea: localStorage, ...change, isTrusted: localStorage.changes.includes(change) });
  render.unmount = () => slots.forEach(slot => slot?.cleanup?.());
  return render;
}

function otherTab(request) {
  const store = tabStorage();
  return mount(request, staff, true, recovery.createWalkInTab(() => store));
}

function review(render) {
  const vm = render();
  vm.addItem(tea);
  vm.setCustomerName('Private guest');
  vm.setNotes('Private note');
  vm.setPromoCode('SAVE');
  render().startReview();
  return render();
}

function timestampedOrder(timestamp, acceptedAt = timestamp, snapshotAt = timestamp) {
  return {
    ...order, createdAt: timestamp,
    statusHistory: [{ ...order.statusHistory[0], at: acceptedAt }],
    promotion: { ...order.promotion, createdAt: snapshotAt },
  };
}

for (const timestamp of [
  '0', '2026-12-22', '2026-12-22T10:00:00Z', '2026-12-22T10:00:00.000',
  '2026-12-22T10:00:00.000+00:00', '2026-12-22T15:30:00.000+05:30',
  '2026-12-22T10:00:00.01Z', '2026-12-22T10:00:00.0000Z',
  '2026-02-30T10:00:00.000Z', '2025-02-29T10:00:00.000Z', '2026-13-01T00:00:00.000Z',
  '2026-12-22T24:00:00.000Z', '2026-12-22T10:60:00.000Z', '2026-12-22T10:00:60.000Z',
]) {
  test(`matching invalid timestamps retain the reservation: ${timestamp}`, async t => {
    const records = browser(t);
    const render = mount(async () => timestampedOrder(timestamp));
    assert.equal(await review(render).submitOrder(), false);
    assert.equal(render().recovery, 'unresolved');
    assert.equal(records.size, 1);
    assert.equal(localStorage.changes.length, 1);
  });
}

for (const timestamp of ['2024-02-29T23:59:59.999Z', '2026-01-01T00:00:00.001Z']) {
  test(`matching backend timestamps release the reservation: ${timestamp}`, async t => {
    const records = browser(t);
    const render = mount(async () => timestampedOrder(timestamp));
    assert.equal(await review(render).submitOrder(), true);
    assert.equal(render().createdOrder.createdAt, timestamp);
    assert.equal(records.size, 0);
  });
}

test('lost response after creation locks the retained review against edits and repeat submissions', async t => {
  const records = browser(t);
  const saved = [];
  const render = mount(async (path, options) => {
    saved.push(options.body);
    throw new Error('Connection lost');
  });
  const original = review(render);
  assert.equal(await original.submitOrder(), false);
  const vm = render();
  assert.equal(vm.recovery, 'unresolved');
  assert.equal(vm.canSubmit, false);
  for (const view of [original, vm]) {
    view.backToEditing();
    view.clearOrder();
    view.addItem(tea);
    view.changeQuantity(tea.id, 2);
    view.removeItem(tea.id);
    view.setPromoCode('');
    view.setCustomerName('');
    view.setNotes('');
    assert.equal(await view.submitOrder(), false);
  }
  assert.equal(saved.length, 1);
  assert.equal(render().orderLines[0].quantity, 1);
  assert.equal(render().promoCode, 'SAVE');
  assert.equal(render().customerName, 'Private guest');
  assert.equal(render().notes, 'Private note');
  assert.equal(records.size, 1);
  assert.match([...records.values()][0], /^[0-9a-f-]{36}$/);
  assert.doesNotMatch(JSON.stringify([...records]), /Private|SAVE|tea/);
});

test('refresh and sign-in restore only the submitting account marker without posting', async t => {
  browser(t);
  let calls = 0;
  const request = async () => { calls++; throw new Error('Timeout'); };
  await review(mount(request)).submitOrder();
  const restored = mount(request)();
  assert.equal(restored.recovery, 'unresolved');
  assert.equal(restored.orderLines.length, 0);
  assert.equal(await restored.submitOrder(), false);
  assert.equal(mount(request, '55555555-5555-4555-8555-555555555555')().recovery, 'ready');
  assert.equal(mount(request, staff, false)().canReadOrders, false);
  assert.equal(calls, 1);
});

test('rapid confirmations send once and a confirmed order clears cart and reservation', async t => {
  const records = browser(t);
  const pending = Promise.withResolvers();
  let calls = 0;
  const render = mount(() => { calls++; return pending.promise; });
  const vm = review(render);
  const first = vm.submitOrder();
  assert.equal(await vm.submitOrder(), false);
  assert.equal(calls, 1);
  assert.equal(records.size, 1);
  pending.resolve(order);
  assert.equal(await first, true);
  assert.equal(render().createdOrder.id, order.id);
  assert.equal(render().orderLines.length, 0);
  assert.equal(records.size, 0);
});

test('confirmed promotion rejection permits correction and a new submission', async t => {
  const records = browser(t);
  let calls = 0;
  const render = mount(async () => {
    if (++calls === 1) throw Object.assign(new Error('Promotion is inactive.'), { status: 409 });
    return { ...order, promotion: null, discount: 0, total: 20 };
  });
  assert.equal(await review(render).submitOrder(), false);
  assert.equal(records.size, 0);
  assert.match(render().submitError, /inactive/);
  render().setPromoCode('');
  assert.equal(render().promoCode, '');
  assert.equal(await render().submitOrder(), true);
  assert.equal(calls, 2);
});

for (const status of [408, 409, 503]) {
  test(`uncertain HTTP ${status} retains the reservation`, async t => {
    const records = browser(t);
    const render = mount(async () => { throw Object.assign(new Error('Promotion outcome unknown'), { status }); });
    await review(render).submitOrder();
    assert.equal(render().recovery, 'unresolved');
    assert.equal(records.size, 1);
  });
}

test('a stale tab cannot submit over a reservation created after mounting', async t => {
  const records = browser(t);
  let calls = 0;
  const render = mount(async () => { calls++; return order; });
  const vm = review(render);
  records.set(recovery.walkInKey(staff), '77777777-7777-4777-8777-777777777777');
  assert.equal(await vm.submitOrder(), false);
  assert.equal(calls, 0);
  assert.equal(render().recovery, 'unresolved');
  assert.equal(records.get(recovery.walkInKey(staff)), '77777777-7777-4777-8777-777777777777');
});

test('an ambiguous success response leaves the marker in place', async t => {
  const records = browser(t);
  const render = mount(async () => ({ ...order, source: 'mobile' }));
  assert.equal(await review(render).submitOrder(), false);
  assert.equal(render().recovery, 'unresolved');
  assert.equal(records.size, 1);
});

test('missing identity or failed storage blocks the POST', async t => {
  browser(t);
  let calls = 0;
  const request = async () => { calls++; return order; };
  assert.equal(mount(request, null)().recovery, 'unavailable');
  localStorage.setItem = () => { throw new Error('Quota'); };
  const render = mount(request);
  await review(render).submitOrder();
  assert.equal(render().recovery, 'unavailable');
  assert.equal(calls, 0);
});

for (const [reason, change] of Object.entries({
  'wrong Staff account': { staffId: '55555555-5555-4555-8555-555555555555' },
  'missing Staff identity': { staffId: undefined },
  'different accepting Staff identity': { statusHistory: [{ status: 'accepted', at: createdAt, changedBy: categoryId }] },
  'malformed history': { statusHistory: [null] },
  'inconsistent acceptance timestamp': timestampedOrder(createdAt, '2026-12-22T10:00:00.001Z'),
  'inconsistent promotion timestamp': timestampedOrder(createdAt, createdAt, '2026-12-22T10:00:00.001Z'),
  'different item': { items: [{ menuItemId: coffee.id, quantity: 1 }] },
  'different quantity': { items: [{ menuItemId: tea.id, quantity: 2 }] },
  'coercible quantity': { items: [{ menuItemId: tea.id, quantity: true }] },
  'empty item': { items: [{}] },
  'missing items': { items: [] },
  'invalid UUID': { id: 'saved' },
  'invalid order number': { orderNumber: 'undefined' },
  'coercible order number': { orderNumber: ['1042'] },
  'different guest': { customerName: 'Other guest' },
  'different notes': { notes: '' },
  'missing promotion identity': { promotion: { ...order.promotion, promotionId: undefined } },
  'missing promotion code': { promotion: { ...order.promotion, promoCode: undefined } },
  'wrong redemption state': { promotion: { ...order.promotion, redemptionState: 'reserved' } },
  'wrong discount calculation': { promotion: { ...order.promotion, discountValue: 25 } },
  'different promotion': { promotion: null },
})) {
  test(`unverified success retains the original marker and review: ${reason}`, async t => {
    const records = browser(t);
    const key = recovery.walkInKey(staff);
    let marker;
    const render = mount(async () => {
      marker = records.get(key);
      return { ...order, ...change };
    });
    assert.equal(await review(render).submitOrder(), false);
    assert.ok(marker);
    assert.equal(records.get(key), marker);
    assert.equal(render().recovery, 'unresolved');
    assert.equal(render().createdOrder, null);
    assert.equal(render().orderLines.length, 1);
  });
}

for (const duplicate of [false, true]) {
  test(`multi-item confirmation ${duplicate ? 'rejects duplicate lines' : 'accepts matching reordered lines'}`, async t => {
    const records = browser(t);
    const render = mount(async () => ({
      ...order, subtotal: 40, total: 38, promotion: { ...order.promotion, orderSubtotal: 40, finalTotal: 38 }, items: [order.items[0], duplicate ? order.items[0] : { ...order.items[0], menuItemId: coffee.id }],
    }));
    render().addItem(coffee);
    assert.equal(await review(render).submitOrder(), !duplicate);
    assert.equal(records.size, duplicate ? 1 : 0);
    assert.equal(render().recovery, duplicate ? 'unresolved' : 'ready');
  });
}

for (const success of [true, false]) {
  test(`lock loser observes the winner's ${success ? 'verified success' : 'uncertain outcome'} without posting`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    let calls = 0;
    const request = () => { calls++; return pending.promise; };
    const winner = otherTab(request);
    const loser = mount(request);
    const first = review(winner);
    const second = review(loser);
    const sent = first.submitOrder();
    const marker = [...records.values()][0];
    assert.ok(marker);
    assert.equal(await second.submitOrder(), false);
    assert.equal(loser().isSubmitting, false);
    assert.equal(loser().recovery, 'unresolved');
    assert.equal([...records.values()][0], marker);
    if (success) pending.resolve(order);
    else pending.reject(new Error('Connection lost'));
    assert.equal(await sent, success);
    loser.storageChanged();
    assert.equal(loser().recovery, success ? 'retained' : 'unresolved');
    assert.equal(loser().canSubmit, false);
    assert.equal(loser().isReviewing, false);
    for (const vm of [second, loser()]) {
      vm.setPromoCode('UPDATED');
      vm.setCustomerName('Changed');
      vm.setNotes('Changed');
      vm.addItem(coffee);
      vm.changeQuantity(tea.id, 1);
      vm.removeItem(tea.id);
      vm.clearOrder();
      vm.startNewOrder();
      vm.startReview();
      assert.equal(await vm.submitOrder(), false);
    }
    loser.storageChanged({ key: 'unrelated' });
    assert.equal(loser().recovery, success ? 'retained' : 'unresolved');
    assert.equal(loser().isReviewing, false);
    assert.equal(loser().createdOrder, null);
    assert.equal(loser().promoCode, 'SAVE');
    assert.equal(loser().customerName, 'Private guest');
    assert.equal(loser().notes, 'Private note');
    assert.deepEqual(loser().orderLines, second.orderLines);
    assert.equal(loser().quantityInOrder(tea.id), 1);
    assert.equal(loser().quantityInOrder(coffee.id), 0);
    assert.deepEqual([...sessionStorage.data.values()], success ? [] : [marker]);
    assert.equal(records.size, success ? 0 : 1);
    assert.equal(calls, 1);
  });

  test(`replacement reservation survives late ${success ? 'success' : 'validation rejection'}`, async t => {
    const records = browser(t);
    const key = recovery.walkInKey(staff);
    const pending = Promise.withResolvers();
    const render = mount(() => pending.promise);
    const sent = review(render).submitOrder();
    assert.ok(records.has(key));
    records.set(key, 'replacement');
    if (success) pending.resolve(order);
    else pending.reject(Object.assign(new Error('Invalid input'), { status: 400 }));
    assert.equal(await sent, false);
    assert.equal(records.get(key), 'replacement');
    assert.equal(render().recovery, 'unresolved');
  });
}

for (const [reason, change] of Object.entries({
  'missing name with Customer fallback': { customerName: undefined },
  'missing notes with empty fallback': { notes: undefined },
  'promotion without code on an unpromoted sale': { promotion: { discountAmount: 10 } },
  'missing promotion field': { promotion: undefined },
  'boolean total': { total: true },
  'non-finite total': { total: Infinity },
  'invalid unit price': { items: [{ ...order.items[0], unitPrice: 'bad' }] },
  'negative unit price': { items: [{ ...order.items[0], unitPrice: -1 }] },
  'fractional cent': { items: [{ ...order.items[0], unitPrice: 20.001 }] },
  'incorrect subtotal': { subtotal: 21, total: 21 },
  'unexplained discount': { discount: 1, total: 19 },
  'unbalanced total': { total: 19 },
})) {
  test(`raw confirmation cannot use defaults or coercion: ${reason}`, async t => {
    const records = browser(t);
    const render = mount(async () => ({
      ...order, customerName: 'Customer', notes: '', promotion: null, total: 20, discount: 0, ...change,
    }));
    const vm = review(render);
    vm.setCustomerName('Customer');
    vm.setNotes('');
    vm.setPromoCode('');
    assert.equal(await render().submitOrder(), false);
    assert.equal(render().recovery, 'unresolved');
    assert.equal(records.size, 1);
    assert.equal(localStorage.changes.length, 1);
  });
}

test('contract limitation: another server UUID and number for an identical sale are indistinguishable', async t => {
  browser(t);
  const other = { ...order, id: '88888888-8888-4888-8888-888888888888', orderNumber: '1043' };
  const render = mount(async () => other);
  assert.equal(await review(render).submitOrder(), true);
  assert.equal(render().createdOrder.id, other.id);
});

for (const outcome of ['confirmed', 'rejected', 'cross-tab rejection', 'unknown conflict', 'replacement']) {
  test(`contended cart after ${outcome} respects the exact reservation and outcome`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    let calls = 0;
    const request = () => { calls++; return pending.promise; };
    const owner = outcome === 'cross-tab rejection' ? otherTab(request) : mount(request);
    const loser = mount(async () => { calls++; return { ...order, promotion: null, discount: 0, total: 20 }; });
    const first = review(owner);
    const second = review(loser);
    const sent = first.submitOrder();
    assert.equal(await second.submitOrder(), false);
    assert.equal(loser().recovery, 'unresolved');
    if (outcome === 'replacement') records.set(accountKey, replacementId);
    if (outcome === 'confirmed' || outcome === 'replacement') pending.resolve(order);
    else pending.reject(Object.assign(new Error(outcome === 'unknown conflict' ? 'Unknown' : 'Promotion is inactive.'), { status: 409 }));
    assert.equal(await sent, outcome === 'confirmed');
    if (outcome === 'cross-tab rejection' || outcome === 'replacement') loser.storageChanged();
    assert.equal(calls, 1);
    assert.equal(loser().createdOrder, null);
    assert.equal(mount(request, categoryId)().canSubmit, true);
    if (outcome === 'rejected') {
      assert.equal(loser().canSubmit, true);
      loser().setPromoCode('');
      loser().startReview();
      assert.equal(await loser().submitOrder(), true);
      assert.equal(calls, 2);
      return;
    }
    assert.equal(loser().canSubmit, false);
    assert.equal(await second.submitOrder(), false);
    assert.equal(calls, 1);
    if (outcome === 'replacement') assert.equal(records.get(accountKey), replacementId);
    else if (outcome === 'unknown conflict') assert.equal(loser().recovery, 'unresolved');
    else {
      assert.equal(loser().recovery, 'retained');
      assert.equal(records.size, 0);
      assert.equal(sessionStorage.data.size, 0);
      const fresh = mount(async () => {
        calls++;
        if (calls === 2) throw Object.assign(new Error('Promotion is inactive.'), { status: 409 });
        return { ...order, customerName: 'New guest' };
      });
      assert.equal(fresh().orderLines.length, 0);
      review(fresh);
      fresh().setCustomerName('New guest');
      const later = fresh().submitOrder();
      loser.storageChanged();
      assert.equal(loser().recovery, 'unresolved');
      assert.equal(await later, false);
      assert.equal(loser().recovery, 'retained');
      assert.equal(loser().canSubmit, false);
      assert.equal(await fresh().submitOrder(), true);
      assert.equal(calls, 3);
      loser.storageChanged();
      assert.equal(loser().recovery, 'retained');
      assert.equal(loser().orderLines.length, 1);
    }
  });
}

test('contention before reservation waits for the observed owner and matching release', async t => {
  const records = browser(t);
  const originalRequest = navigator.locks.request;
  navigator.locks.request = (_key, _options, run) => run(null);
  let calls = 0;
  const tab = mount(async () => { calls++; return order; });
  const stale = review(tab);
  assert.equal(await stale.submitOrder(), false);
  assert.equal(tab().recovery, 'waiting');
  assert.equal(records.size, 0);
  navigator.locks.request = originalRequest;
  tab.storageChanged({});
  stale.setPromoCode('EDIT');
  assert.equal(tab().promoCode, 'SAVE');
  assert.equal(await stale.submitOrder(), false);
  assert.equal(calls, 0);
  const pending = Promise.withResolvers();
  const winner = review(otherTab(() => pending.promise)).submitOrder();
  tab.storageChanged();
  assert.equal(tab().recovery, 'unresolved');
  pending.resolve(order);
  assert.equal(await winner, true);
  const release = localStorage.changes.at(-1);
  tab.storageChanged({ ...release, key: 'different-account' });
  assert.equal(tab().canSubmit, false);
  tab.storageChanged(release);
  tab.storageChanged(release);
  assert.equal(tab().recovery, 'retained');
  assert.equal(tab().canSubmit, false);
  assert.equal(tab().isReviewing, false);
  assert.equal(calls, 0);
});

test('bare removal, stale release events and replacement cannot unlock a waiting tab', async t => {
  const records = browser(t);
  const key = recovery.walkInKey(staff);
  let calls = 0;
  const tab = mount(async () => { calls++; return order; });
  const stale = review(tab);
  const marker = '77777777-7777-4777-8777-777777777777';
  localStorage.setItem(key, marker);
  assert.equal(await stale.submitOrder(), false);
  localStorage.removeItem(key);
  tab.storageChanged();
  tab.storageChanged();
  assert.equal(tab().canSubmit, false);
  assert.equal(await stale.submitOrder(), false);
  localStorage.setItem(key, '88888888-8888-4888-8888-888888888888');
  tab.storageChanged({ key, oldValue: 'released:' + marker, newValue: null });
  assert.equal(tab().canSubmit, false);
  assert.equal(await stale.submitOrder(), false);
  assert.equal(records.get(key), '88888888-8888-4888-8888-888888888888');
  assert.equal(calls, 0);
});

const accountKey = recovery.walkInKey(staff);
const observationKey = accountKey + '.observation';
const observedId = '77777777-7777-4777-8777-777777777777';
const replacementId = '88888888-8888-4888-8888-888888888888';

test('observed reservation survives remount, bare removal and an unrelated release', async t => {
  browser(t);
  let calls = 0;
  const request = async () => { calls++; return order; };
  localStorage.setItem(accountKey, observedId);
  const first = mount(request);
  assert.equal(first().recovery, 'unresolved');
  first.unmount();
  const restored = mount(request);
  assert.equal(restored().recovery, 'unresolved');
  localStorage.removeItem(accountKey);
  restored.storageChanged();
  assert.equal(restored().recovery, 'waiting');
  restored.unmount();

  const next = mount(request, staff, true, recovery.createWalkInTab());
  assert.equal(next().recovery, 'waiting');
  next.storageChanged({ key: accountKey, oldValue: 'released:' + replacementId, newValue: null });
  assert.equal(await review(next).submitOrder(), false);
  assert.equal(sessionStorage.getItem(observationKey), observedId);
  assert.equal(mount(request, categoryId)().recovery, 'ready');
  assert.equal(calls, 0);
});

test('unidentified contention remains blocked after remount and a later unrelated sale', async t => {
  browser(t);
  let calls = 0;
  const request = async () => { calls++; return order; };
  const original = navigator.locks.request;
  navigator.locks.request = (_, options, run) => run(null);
  const first = mount(request);
  assert.equal(await review(first).submitOrder(), false);
  first.unmount();
  navigator.locks.request = original;
  assert.equal(sessionStorage.getItem(observationKey), 'waiting');
  const next = mount(request);
  assert.equal(next().recovery, 'waiting');
  const pending = Promise.withResolvers();
  const sent = review(otherTab(() => pending.promise)).submitOrder();
  next.storageChanged();
  pending.resolve(order);
  assert.equal(await sent, true);
  next.storageChanged();
  assert.equal(await review(next).submitOrder(), false);
  assert.equal(next().canSubmit, false);
  assert.equal(calls, 0);
});

for (const missed of [true, false]) {
  test(`remounted observer ${missed ? 'misses the release and stays blocked' : 'receives the exact release and resumes'}`, async t => {
    browser(t);
    const pending = Promise.withResolvers();
    const sent = review(otherTab(() => pending.promise)).submitOrder();
    const observer = mount(async () => order);
    assert.equal(observer().recovery, 'unresolved');
    const marker = localStorage.getItem(accountKey);
    assert.equal(sessionStorage.getItem(observationKey), marker);
    observer.unmount();
    const next = mount(async () => order);
    if (!missed) assert.equal(next().recovery, 'unresolved');
    pending.resolve(order);
    assert.equal(await sent, true);
    if (!missed) next.storageChanged();
    assert.equal(next().recovery, missed ? 'waiting' : 'ready');
    assert.equal(sessionStorage.getItem(observationKey), missed ? marker : null);
    next.unmount();
    assert.equal(mount(async () => order)().canSubmit, !missed);
  });
}

test('malformed owner and observation records fail closed across remounts', t => {
  browser(t);
  localStorage.setItem(accountKey, 'released:');
  const first = mount(async () => order);
  assert.equal(first().recovery, 'blocked');
  first.unmount();
  localStorage.removeItem(accountKey);
  assert.equal(mount(async () => order)().recovery, 'blocked');
  sessionStorage.setItem(observationKey, 'damaged');
  assert.equal(mount(async () => order)().recovery, 'blocked');
  assert.equal(sessionStorage.getItem(observationKey), 'damaged');
});

test('replacement while unmounted cannot take over the original observation', t => {
  browser(t);
  localStorage.setItem(accountKey, observedId);
  const first = mount(async () => order);
  assert.equal(first().recovery, 'unresolved');
  first.unmount();
  localStorage.setItem(accountKey, replacementId);
  const next = mount(async () => order);
  assert.equal(next().recovery, 'blocked');
  assert.equal(localStorage.getItem(accountKey), replacementId);
  assert.equal(sessionStorage.getItem(observationKey), 'blocked:' + observedId);
  localStorage.removeItem(accountKey);
  next.storageChanged({ key: accountKey, oldValue: 'released:' + replacementId, newValue: null });
  assert.equal(next().canSubmit, false);
  assert.equal(mount(async () => order)().recovery, 'blocked');
});

test('stale callback cannot clear replacement observation or owner reservation', async t => {
  browser(t);
  const pending = Promise.withResolvers();
  const first = mount(() => pending.promise);
  const sent = review(first).submitOrder();
  const previous = sessionStorage.getItem(observationKey);
  assert.ok(previous);
  first.unmount();
  localStorage.setItem(accountKey, replacementId);
  sessionStorage.setItem(observationKey, replacementId);
  const next = mount(async () => order);
  assert.equal(next().recovery, 'unresolved');
  pending.resolve(order);
  assert.equal(await sent, false);
  next.storageChanged({ key: accountKey, oldValue: 'released:' + previous, newValue: null });
  assert.equal(localStorage.getItem(accountKey), replacementId);
  assert.equal(sessionStorage.getItem(observationKey), replacementId);
  assert.equal(next().canSubmit, false);
});

for (const outcome of ['timeout', 'unknown conflict', 'invalid confirmation', 'pending']) {
  test(`document ownership survives loss of both records after ${outcome}`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    let calls = 0;
    const request = () => { calls++; return pending.promise; };
    const owner = mount(request);
    const sent = review(owner).submitOrder();
    const marker = records.get(accountKey);
    assert.match(marker, /^[0-9a-f-]{36}$/);
    assert.deepEqual([...sessionStorage.data], [[observationKey, marker]]);
    if (outcome === 'timeout') pending.reject(new Error('Timeout'));
    if (outcome === 'unknown conflict') pending.reject(Object.assign(new Error('Unknown'), { status: 409 }));
    if (outcome === 'invalid confirmation') pending.resolve({ ...order, items: [] });
    if (outcome !== 'pending') assert.equal(await sent, false);
    owner.unmount();
    records.delete(accountKey);
    sessionStorage.removeItem(observationKey);
    assert.equal(currentTab.initial(accountKey).marker, marker);
    const next = mount(request);
    assert.equal(next().canSubmit, false);
    if (outcome === 'pending') {
      pending.resolve(order);
      assert.equal(await sent, false);
    }
    next.storageChanged({ key: accountKey, oldValue: 'released:' + marker, newValue: null });
    assert.equal(await review(next).submitOrder(), false);
    assert.equal(mount(request, categoryId)().canSubmit, true);
    assert.equal(calls, 1);
    assert.equal(records.size, 0);
    assert.equal(sessionStorage.data.size, 0);
  });
}

test('locked preflight blocks an already prepared component after both owner records disappear', async t => {
  const records = browser(t);
  let calls = 0;
  const request = async () => { calls++; throw new Error('Lost response'); };
  const stale = review(mount(request));
  assert.equal(await review(mount(request)).submitOrder(), false);
  const marker = records.get(accountKey);
  records.delete(accountKey);
  sessionStorage.removeItem(observationKey);
  const lock = navigator.locks.request;
  let checks = 0;
  navigator.locks.request = (...args) => { checks++; return lock(...args); };
  assert.equal(await stale.submitOrder(), false);
  assert.equal(checks, 1);
  assert.equal(calls, 1);
  assert.equal(currentTab.initial(accountKey).marker, marker);
  assert.equal(records.size, 0);
  assert.equal(sessionStorage.data.size, 0);
});

test('observer remembers the exact missing attempt without adopting a replacement', async t => {
  const records = browser(t);
  records.set(accountKey, observedId);
  const first = mount(async () => assert.fail('Unexpected POST'));
  assert.equal(first().recovery, 'unresolved');
  first.unmount();
  records.delete(accountKey);
  sessionStorage.removeItem(observationKey);
  const next = mount(async () => assert.fail('Unexpected POST'));
  assert.equal(next().canSubmit, false);
  assert.equal(currentTab.initial(accountKey).marker, observedId);
  localStorage.setItem(accountKey, 'released:' + observedId);
  localStorage.removeItem(accountKey);
  next.storageChanged();
  assert.equal(next().canSubmit, false);
  assert.equal(sessionStorage.data.size, 0);
  records.set(accountKey, replacementId);
  next.storageChanged();
  assert.equal(next().canSubmit, false);
  assert.equal(records.get(accountKey), replacementId);
  assert.equal(sessionStorage.data.size, 0);
  records.delete(accountKey);
  assert.equal(currentTab.initial(accountKey).marker, observedId);
});

test('unidentified contention remains unbound after the waiting record disappears', async t => {
  const records = browser(t);
  const lock = navigator.locks.request;
  navigator.locks.request = (_, options, run) => run(null);
  const first = mount(async () => assert.fail('Unexpected POST'));
  assert.equal(await review(first).submitOrder(), false);
  first.unmount();
  navigator.locks.request = lock;
  sessionStorage.removeItem(observationKey);
  const next = mount(async () => assert.fail('Unexpected POST'));
  assert.deepEqual(currentTab.initial(accountKey), { state: 'waiting', unbound: true });
  assert.equal(await review(next).submitOrder(), false);
  assert.equal(next().canSubmit, false);
  assert.equal(records.size, 0);
  assert.equal(sessionStorage.data.size, 0);
});

test('uncertain owner retains only the account key and UUID even after owner slot loss', async t => {
  browser(t);
  const first = mount(async () => { throw new Error('Timeout'); });
  assert.equal(await review(first).submitOrder(), false);
  const marker = localStorage.getItem(accountKey);
  assert.match(marker, /^[0-9a-f-]{36}$/);
  assert.deepEqual([...sessionStorage.data], [[observationKey, marker]]);
  first.unmount();
  localStorage.removeItem(accountKey);
  assert.equal(mount(async () => order)().recovery, 'waiting');
});

for (const operation of ['getItem', 'setItem']) {
  test(`sessionStorage ${operation} failure prevents submission and survives component remount`, async t => {
    browser(t);
    let calls = 0;
    const request = async () => { calls++; return order; };
    const vm = review(mount(request));
    const original = sessionStorage[operation];
    sessionStorage[operation] = () => { throw new Error('Storage denied'); };
    assert.equal(await vm.submitOrder(), false);
    sessionStorage[operation] = original;
    assert.equal(mount(request)().canSubmit, false);
    assert.equal(calls, 0);
  });
}

test('observation removal failure keeps the losing tab blocked', async t => {
  browser(t);
  const pending = Promise.withResolvers();
  const sent = review(otherTab(() => pending.promise)).submitOrder();
  const next = mount(async () => order);
  assert.equal(next().recovery, 'unresolved');
  sessionStorage.removeItem = () => { throw new Error('Denied'); };
  pending.resolve(order);
  assert.equal(await sent, true);
  next.storageChanged();
  assert.equal(next().canSubmit, false);
  assert.ok(sessionStorage.getItem(observationKey));
  assert.equal(mount(async () => order)().canSubmit, false);
});

for (const unmount of [false, true]) {
  test(`verified promotion rejection reaches matching observers with owner ${unmount ? 'unmounted' : 'mounted'}`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    let calls = 0;
    const request = () => { calls++; return pending.promise; };
    const owner = mount(request);
    const sent = review(owner).submitOrder();
    const marker = records.get(accountKey);
    if (unmount) owner.unmount();
    const observers = [mount(request), mount(request)];
    for (const observer of observers) assert.equal(observer().recovery, 'unresolved');
    const gap = currentTab.initial(accountKey);
    assert.equal(gap.marker, marker);
    let unrelated = 0;
    currentTab.subscribe(recovery.walkInKey(categoryId), () => marker, () => unrelated++);
    currentTab.subscribe(accountKey, () => replacementId, () => unrelated++);
    currentTab.subscribe(accountKey, () => undefined, () => unrelated++);
    const snapshots = [];
    currentTab.subscribe(accountKey, () => marker, () => {
      snapshots.push([records.has(accountKey), sessionStorage.getItem(observationKey)]);
    });
    pending.reject(Object.assign(new Error('Promotion is inactive.'), { status: 409 }));
    assert.equal(await sent, false);
    assert.deepEqual(snapshots, [[false, null]]);
    assert.equal(unrelated, 0);
    if (!unmount) {
      assert.match(owner().submitError, /inactive/);
      assert.equal(owner().createdOrder, null);
      assert.equal(owner().canSubmit, true);
    }
    assert.deepEqual(currentTab.observe(accountKey, gap), { state: 'ready', outcome: 'rejected' });
    for (const observer of observers) {
      assert.equal(observer().canSubmit, true);
      observer.storageChanged({ key: 'unrelated' });
      assert.equal(observer().recovery, 'ready');
      assert.equal(observer().createdOrder, null);
      observer.unmount();
    }
    assert.equal(sessionStorage.getItem(observationKey), null);
    assert.equal(mount(request)().recovery, 'ready');
    assert.equal(calls, 1);

    const unknown = { state: 'waiting', unbound: true };
    assert.equal(currentTab.observe(accountKey, unknown, undefined, false, false).state, 'waiting');
    records.set(accountKey, replacementId);
    assert.equal(currentTab.observe(accountKey, gap).state, 'blocked');
    assert.equal(records.get(accountKey), replacementId);
    sessionStorage.setItem(observationKey, replacementId);
    assert.equal(currentTab.observe(accountKey, gap).state, 'blocked');
    assert.equal(sessionStorage.getItem(observationKey), replacementId);
  });
}

for (const failure of ['primary cleanup', 'secondary cleanup', 'replacement', 'unknown conflict', 'network failure']) {
  test(`no private rejection evidence on ${failure}`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    const owner = mount(() => pending.promise);
    const sent = review(owner).submitOrder();
    const marker = records.get(accountKey);
    const observer = mount();
    assert.equal(observer().recovery, 'unresolved');
    let notifications = 0;
    currentTab.subscribe(accountKey, () => marker, () => notifications++);
    const deny = () => { throw new Error('Denied'); };
    if (failure === 'primary cleanup') localStorage.removeItem = deny;
    if (failure === 'secondary cleanup') sessionStorage.removeItem = deny;
    if (failure === 'replacement') records.set(accountKey, replacementId);
    const message = failure === 'unknown conflict' ? 'Unknown conflict' : 'Promotion is inactive.';
    pending.reject(failure === 'network failure' ? new TypeError('Network failure')
      : Object.assign(new Error(message), { status: 409 }));
    assert.equal(await sent, false);
    assert.equal(notifications, 0);
    assert.equal(owner().createdOrder, null);
    assert.equal(owner().canSubmit, false);
    if (failure === 'replacement') assert.equal(records.get(accountKey), replacementId);
    if (failure === 'unknown conflict') records.delete(accountKey);
    observer.storageChanged({ key: accountKey, oldValue: 'released:' + marker, newValue: null });
    assert.equal(observer().canSubmit, false);
    assert.equal(observer().createdOrder, null);
    assert.ok(sessionStorage.getItem(observationKey));
  });
}

test('verified local completion reaches only mounted observers for this account and reservation', async t => {
  const records = browser(t);
  const pending = Promise.withResolvers();
  const original = mount(() => pending.promise);
  const sent = review(original).submitOrder();
  const marker = records.get(accountKey);
  original.unmount();
  const observers = [mount(), mount(), mount()];
  for (const observer of observers) assert.equal(observer().recovery, 'unresolved');
  const removed = observers.pop();
  removed.unmount();
  const gap = currentTab.initial(accountKey);
  let unrelated = 0;
  const stopAccount = currentTab.subscribe(recovery.walkInKey(categoryId), () => marker, () => unrelated++);
  const stopMarker = currentTab.subscribe(accountKey, () => replacementId, () => unrelated++);
  let notified = 0;
  const stop = currentTab.subscribe(accountKey, () => marker, () => {
    assert.equal(localStorage.getItem(accountKey), null);
    assert.equal(sessionStorage.getItem(observationKey), null);
    notified++;
  });
  pending.resolve(order);
  await sent;
  assert.equal(notified, 1);
  assert.equal(unrelated, 0);
  assert.equal(removed().recovery, 'unresolved');
  assert.equal(currentTab.observe(accountKey, gap).state, 'ready');
  assert.equal(currentTab.observe(accountKey, gap).outcome, 'confirmed');
  for (const observer of observers) {
    assert.equal(observer().canSubmit, true);
    observer.storageChanged({ key: 'unrelated' });
    assert.equal(observer().recovery, 'ready');
    observer.unmount();
  }
  assert.equal(sessionStorage.data.size, 0);
  assert.equal(mount()().recovery, 'ready');
  stop();
  stopAccount();
  stopMarker();
  // A delayed effect seeing a newer reservation must fail closed.
  localStorage.setItem(accountKey, replacementId);
  assert.equal(currentTab.observe(accountKey, gap).state, 'blocked');
  assert.equal(records.get(accountKey), replacementId);
});

for (const outcome of ['timeout', 'invalid confirmation', 'failed release', 'replacement']) {
  test(`local observers receive no completion on ${outcome}`, async t => {
    const records = browser(t);
    const pending = Promise.withResolvers();
    const original = mount(() => pending.promise);
    const sent = review(original).submitOrder();
    const marker = records.get(accountKey);
    original.unmount();
    const observers = [mount(), mount()];
    for (const observer of observers) assert.equal(observer().recovery, 'unresolved');
    let notified = 0;
    currentTab.subscribe(accountKey, () => marker, () => notified++);
    if (outcome === 'replacement') records.set(accountKey, replacementId);
    if (outcome === 'failed release') sessionStorage.removeItem = () => { throw new Error('Denied'); };
    if (outcome === 'timeout') pending.reject(new Error('Timeout'));
    else pending.resolve(outcome === 'invalid confirmation' ? { ...order, items: [] } : order);
    await sent;
    assert.equal(notified, 0);
    for (const observer of observers) {
      observer.storageChanged();
      assert.equal(observer().canSubmit, false);
    }
    assert.ok(sessionStorage.getItem(observationKey));
    if (outcome === 'replacement') assert.equal(records.get(accountKey), replacementId);
  });
}

test('an arbitrary matching storage event cannot authorize a local or remote completion', t => {
  browser(t);
  localStorage.setItem(accountKey, observedId);
  const observer = mount();
  assert.equal(observer().recovery, 'unresolved');
  localStorage.removeItem(accountKey);
  observer.storageChanged({ key: accountKey, oldValue: 'released:' + observedId, newValue: null });
  assert.equal(observer().canSubmit, false);
  assert.equal(sessionStorage.getItem(observationKey), observedId);
});

for (const stored of [false, true]) {
  test(`primary write throws ${stored ? 'after' : 'before'} storing: verified rollback permits remount`, async t => {
    const records = browser(t);
    let calls = 0;
    const request = async () => { calls++; return order; };
    const render = mount(request);
    const write = localStorage.setItem;
    localStorage.setItem = (key, value) => {
      if (stored) records.set(key, value);
      throw new Error('Quota');
    };
    assert.equal(await review(render).submitOrder(), false);
    assert.equal(records.size, 0);
    assert.equal(sessionStorage.data.size, 0);
    assert.equal(calls, 0);
    assert.match(render().submitError, /not sent/);
    localStorage.setItem = write;
    assert.equal(render().canSubmit, true);
    render().setPromoCode('EDIT');
    assert.equal(render().promoCode, 'EDIT');
    render.unmount();
    assert.equal(mount(request)().recovery, 'ready');
    assert.equal(calls, 0);
  });
}

for (const failure of ['primary read-back', 'secondary removal', 'primary replacement',
  'secondary replacement', 'malformed primary', 'cleanup read-back', 'final verification']) {
  test(`pre-invocation ${failure} failure keeps protection`, async t => {
    const records = browser(t);
    let calls = 0;
    const render = mount(async () => { calls++; return order; });
    const vm = review(render);
    const read = localStorage.getItem;
    const denied = () => { throw new Error('Denied'); };
    localStorage.setItem = (key, value) => {
      records.set(key, value);
      if (failure === 'primary read-back') {
        localStorage.getItem = denied;
        return;
      }
      if (failure === 'primary replacement') records.set(key, replacementId);
      if (failure === 'secondary replacement') sessionStorage.setItem(observationKey, replacementId);
      if (failure === 'malformed primary') records.set(key, 'broken');
      if (failure === 'secondary removal') sessionStorage.removeItem = denied;
      if (failure === 'cleanup read-back') localStorage.removeItem = () => {};
      if (failure === 'final verification') sessionStorage.removeItem = name => {
        sessionStorage.data.delete(name);
        localStorage.getItem = denied;
      };
      throw new Error('Write failed');
    };
    assert.equal(await vm.submitOrder(), false);
    assert.equal(render().recovery, 'unavailable');
    localStorage.getItem = read;
    assert.equal(mount()().canSubmit, false);
    assert.equal(calls, 0);
    if (failure === 'primary replacement') assert.equal(records.get(accountKey), replacementId);
    if (failure === 'secondary replacement') {
      assert.equal(sessionStorage.getItem(observationKey), replacementId);
      assert.ok(records.has(accountKey));
    }
    if (failure === 'malformed primary') assert.equal(records.get(accountKey), 'broken');
  });
}

for (const failure of ['synchronous throw', 'rejected promise', 'invalid response']) {
  test(`no setup rollback after invocation: ${failure}`, async t => {
    const records = browser(t);
    let calls = 0;
    const result = await recovery.submitWalkIn(accountKey, {}, () => true, () => {
      calls++;
      if (failure === 'synchronous throw') throw new Error('Connection lost');
      if (failure === 'rejected promise') return Promise.reject(new Error('Timeout'));
      return null;
    }, currentTab);
    assert.equal(calls, 1);
    assert.equal(result.state, 'unresolved');
    assert.ok(records.get(accountKey));
    assert.equal(sessionStorage.getItem(observationKey), records.get(accountKey));
    assert.equal(mount()().canSubmit, false);
  });
}
