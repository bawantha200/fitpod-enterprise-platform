const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../src/shared/db/db');
const cafeRoutes = require('../src/modules/cafe/routes/cafeRoutes');
const cafeOrderController = require('../src/modules/cafe/controllers/cafeOrderController');
const cafeOrderValidators = require('../src/modules/cafe/validators/cafeOrderValidators');
const cafePromotionService = require('../src/modules/cafe/services/cafePromotionService');
const validateRequest = require('../src/shared/http/validateRequest');
const { createOperationalStaffRouter } = require('../src/modules/staff/routes/operationalStaffRoutes');
const { NOW, KEY, CAFE_ID, compact, identity } = require('./staffQualificationSupport.cjs');

const CUSTOMER_ID = 'b1a83be2-03fb-4d4d-9a93-8000b23d4420';
const OTHER_CUSTOMER_ID = 'b1a83be2-03fb-4d4d-9a93-8000b23d4421';
const CUSTOMER_PROFILE_ID = 'ca7a0000-0000-4000-8000-000000000001';
const OTHER_CUSTOMER_PROFILE_ID = 'ca7a0000-0000-4000-8000-000000000002';
const STAFF_PROFILE_ID = 'ca7a0000-0000-4000-8000-000000000003';
const ITEM_A = 'ca11a000-0000-4000-8000-000000000001';
const ITEM_B = 'ca11a000-0000-4000-8000-000000000002';
const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;
const TEST_JWT_SECRET = 'cafe-order-tests-only-not-a-production-secret';
const adminToken = compact();
const staffToken = 's'.repeat(43);
let server;
let baseUrl;
let nextOrderNumber = 500;
let failItemInsert = false;
let capturedOrderInsert;
let lastOrderListSql = '';
let lastOrderListValues = [];
const transactionLog = [];
const menu = new Map([
  [ITEM_A, { id: ITEM_A, category_id: 'da7a0000-0000-4000-8000-000000000001', name: 'Tea', selling_price: '125.50', is_available: true, deleted_at: null, category_is_active: true }],
  [ITEM_B, { id: ITEM_B, category_id: 'da7a0000-0000-4000-8000-000000000002', name: 'Toast', selling_price: '75.25', is_available: true, deleted_at: null, category_is_active: true }],
]);
const orders = new Map();
const itemsByOrder = new Map();
const historyByOrder = new Map();
const redemptionsByOrder = new Map();

function pgResult(rows = []) { return { rows, rowCount: rows.length }; }
function customerToken(userId = CUSTOMER_ID) {
  return jwt.sign({ userId, userType: 'CUSTOMER' }, TEST_JWT_SECRET, { expiresIn: '5m' });
}

function operationalStaffHeaders(json = false) {
  const origin = `http://localhost:${server.address().port}`;
  return {
    host: new URL(origin).host,
    origin,
    cookie: `__Host-fitpod-operational-staff=${staffToken}`,
    'x-fitpod-operational-staff': 'v1',
    ...(json ? { 'content-type': 'application/json' } : {}),
  };
}

function orderRow(orderId, values) {
  const [, customerId, staffId, guestName, guestPhone, totalAmount, orderType, status, paymentMethod, pickupAt, notes] = values;
  return {
    id: orderId, order_number: nextOrderNumber++, customer_id: customerId, staff_id: staffId,
    guest_name: guestName, guest_phone: guestPhone, total_amount: totalAmount, order_type: orderType,
    status, payment_method: paymentMethod, pickup_at: pickupAt, notes,
    created_at: new Date('2026-12-15T10:00:00Z'), updated_at: new Date('2026-12-15T10:00:00Z'),
    account_customer_id: customerId ? CUSTOMER_ID : null,
    account_customer_name: customerId ? 'Test Customer' : null,
    account_staff_user_id: staffId ? CAFE_ID : null,
  };
}

const originalPoolQuery = pool.query;
const originalPoolConnect = pool.connect;

const cafe = require('../src/modules/cafe/repositories/cafePool');
const originalCafe = { query: cafe.query, connect: cafe.connect };
after(() => Object.assign(cafe, originalCafe));

before(async () => {
  // Authentication uses the shared pool. Route the separate Cafe adapter to
  // this suite's SQL fixtures only, without opening a database connection.
  cafe.query = (...args) => pool.query(...args);
  cafe.connect = (...args) => pool.connect(...args);
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  pool.query = async (sql, values = []) => {
    const text = String(sql);
    if (text.includes('staff_portal_sessions')) {
      return pgResult([{ id: CAFE_ID, name: 'Cafe Staff' }]);
    }
    if (text.includes('staff_profiles') && text.includes('permissions')) {
      return pgResult([{ permissions: [
        'cafe.orders.read', 'cafe.orders.create_walk_in', 'cafe.orders.accept',
        'cafe.orders.reject', 'cafe.orders.prepare', 'cafe.orders.mark_ready', 'cafe.orders.complete',
      ] }]);
    }
    if (text.includes('FROM revoked_auth_sessions')) return pgResult([]);
    if (text.includes('JOIN customer_profiles cp ON cp.user_id = u.id')) {
      return [CUSTOMER_ID, OTHER_CUSTOMER_ID].includes(values[0]) ? pgResult([{ id: values[0] }]) : pgResult([]);
    }
    if (text.includes('FROM public.cafe_order_status_history')) {
      const rows = values[0].flatMap((id) => historyByOrder.get(id) || []);
      return pgResult(rows);
    }
    if (text.includes('FROM public.cafe_promotion_redemptions')) {
      const rows = values[0].flatMap((id) => {
        const redemption = redemptionsByOrder.get(id);
        return redemption ? [redemption] : [];
      });
      return pgResult(rows);
    }
    if (text.includes('FROM public.cafe_promotions p')) return pgResult([]);
    if (text.includes('FROM public.order_items')) {
      const rows = values[0].flatMap((id) => itemsByOrder.get(id) || []);
      return pgResult(rows);
    }
    if (text.includes('FROM public.cafe_orders o')) {
      if (text.includes('LIMIT')) { lastOrderListSql = text; lastOrderListValues = values; }
      const rows = [...orders.values()].filter((row) => {
        if (text.includes('o.customer_id = (SELECT id FROM public.customer_profiles WHERE user_id = $1)')) {
          const profileId = values[0] === CUSTOMER_ID ? CUSTOMER_PROFILE_ID : OTHER_CUSTOMER_PROFILE_ID;
          return row.customer_id === profileId;
        }
        if (text.includes('o.id = $1')) {
          const profileId = values[1] === undefined ? null
            : values[1] === CUSTOMER_ID ? CUSTOMER_PROFILE_ID : OTHER_CUSTOMER_PROFILE_ID;
          return row.id === values[0] && (profileId === null || row.customer_id === profileId);
        }
        return true;
      }).sort((a, b) => text.includes('ORDER BY o.created_at ASC')
        ? a.order_number - b.order_number
        : text.includes('ORDER BY o.updated_at DESC')
          ? new Date(b.updated_at) - new Date(a.updated_at) || b.order_number - a.order_number
          : b.order_number - a.order_number);
      const limit = values.find((value) => typeof value === 'number' && value <= 500);
      const offset = values.find((value) => typeof value === 'number' && value > 500);
      return pgResult(limit === undefined ? rows : rows.slice(offset || 0, (offset || 0) + limit));
    }
    throw new Error(`Unexpected pool query in Café order test: ${text}`);
  };

  pool.connect = async () => {
    let txOrders = orders;
    let txItems = itemsByOrder;
    let txHistory = historyByOrder;
    let txRedemptions = redemptionsByOrder;
    const replaceMap = (target, source) => {
      target.clear();
      for (const [key, value] of source) target.set(key, value);
    };
    const client = {
      async query(sql, values = []) {
        const text = String(sql);
        if (text === 'BEGIN') {
          txOrders = new Map([...orders].map(([key, value]) => [key, { ...value }]));
          txItems = new Map([...itemsByOrder].map(([key, value]) => [key, [...value]]));
          txHistory = new Map([...historyByOrder].map(([key, value]) => [key, [...value]]));
          txRedemptions = new Map([...redemptionsByOrder].map(([key, value]) => [key, { ...value }]));
          transactionLog.push('BEGIN');
          return pgResult([]);
        }
        if (text === 'COMMIT') {
          replaceMap(orders, txOrders); replaceMap(itemsByOrder, txItems); replaceMap(historyByOrder, txHistory);
          replaceMap(redemptionsByOrder, txRedemptions);
          transactionLog.push('COMMIT');
          return pgResult([]);
        }
        if (text === 'ROLLBACK') { transactionLog.push('ROLLBACK'); return pgResult([]); }
        if (text.startsWith('SET LOCAL ')) return pgResult([]);
        if (text.includes('FROM public.cafe_promotions p CROSS JOIN cart')) return pgResult([]);
        if (text.includes('pg_advisory_xact_lock')) return pgResult([]);
        if (text.includes('o.checkout_key=$2')) {
          return pgResult([...txOrders.values()].filter(row =>
            row.customer_id === values[0] && row.checkout_key === values[1]));
        }
        if (text.includes('FROM public.customer_profiles WHERE user_id = $1')) {
          return pgResult(values[0] === CUSTOMER_ID ? [{ id: CUSTOMER_PROFILE_ID }] : []);
        }
        if (text.includes('FROM public.staff_profiles WHERE user_id = $1')) {
          return pgResult(values[0] === CAFE_ID ? [{ id: STAFF_PROFILE_ID }] : []);
        }
        if (text.includes('FROM public.cafe_items')) {
          return pgResult(values[0].map((id) => menu.get(id)).filter(Boolean));
        }
        if (text.includes('FROM public.order_items oi')) {
          return pgResult(values[0].flatMap((id) => txItems.get(id) || []));
        }
        if (text.includes('FROM public.cafe_order_status_history')) {
          return pgResult(values[0].flatMap((id) => txHistory.get(id) || []));
        }
        if (text.includes('FROM public.cafe_promotion_redemptions')) {
          return pgResult(values[0].flatMap((id) => {
            const redemption = txRedemptions.get(id);
            return redemption ? [redemption] : [];
          }));
        }
        if (text.includes('INSERT INTO public.cafe_orders')) {
          capturedOrderInsert = { sql: text, values };
          const id = values[0];
          const row = { ...orderRow(id, values), checkout_key: values[11], checkout_digest: values[12] };
          txOrders.set(id, row);
          txItems.set(id, []);
          txHistory.set(id, []);
          return pgResult([row]);
        }
        if (text.includes('INSERT INTO public.order_items')) {
          if (failItemInsert) throw new Error('fixture order item insert failure');
          const [orderId, itemId, quantity, unitPrice, itemName, categoryId] = values;
          txItems.get(orderId).push({ order_id: orderId, item_id: itemId, quantity, unit_price: unitPrice, name: itemName, category_id: categoryId });
          return pgResult([]);
        }
        if (text.includes('INSERT INTO public.cafe_promotion_redemptions')) {
          const [promotionId, orderId, customerId, promotionName, promoCode, discountType,
            discountValue, orderSubtotal, eligibleSubtotal, discountAmount, finalTotal, redemptionState] = values;
          txRedemptions.set(orderId, {
            promotion_id: promotionId, order_id: orderId, customer_id: customerId,
            promotion_name_snapshot: promotionName, promo_code_snapshot: promoCode,
            discount_type_snapshot: discountType, discount_value_snapshot: discountValue,
            order_subtotal_amount: orderSubtotal, eligible_subtotal_amount: eligibleSubtotal,
            discount_amount: discountAmount, final_total: finalTotal, redemption_state: redemptionState,
            created_at: new Date('2026-12-15T10:00:00Z'), redeemed_at: redemptionState === 'redeemed' ? new Date() : null,
            released_at: null,
          });
          return pgResult([]);
        }
        if (text.includes('INSERT INTO public.cafe_order_status_history')) {
          const [orderId, status, changedBy, note] = values;
          txHistory.get(orderId).push({ order_id: orderId, status, changed_by: changedBy, note, created_at: new Date('2026-12-15T10:00:00Z') });
          return pgResult([]);
        }
        if (text.includes('UPDATE public.cafe_promotion_redemptions')) {
          const redemption = txRedemptions.get(values[0]);
          if (redemption) {
            if (text.includes("SET redemption_state = 'redeemed'")) {
              redemption.redemption_state = 'redeemed';
              redemption.redeemed_at ||= new Date('2026-12-15T10:05:00Z');
            } else {
              redemption.redemption_state = 'released';
              redemption.released_at ||= new Date('2026-12-15T10:05:00Z');
            }
          }
          return pgResult([]);
        }
        if (text.includes('FROM public.cafe_promotion_redemptions')
            && text.includes('WHERE order_id = ANY($1::uuid[])')) {
          return pgResult(values[0].flatMap((id) => {
            const redemption = txRedemptions.get(id);
            return redemption ? [redemption] : [];
          }));
        }
        if (text.includes('FROM public.cafe_orders WHERE id = $1 FOR UPDATE')) {
          const row = txOrders.get(values[0]);
          return pgResult(row ? [{ ...row }] : []);
        }
        if (text.includes('FROM public.cafe_order_finance WHERE order_id')) {
          return pgResult([{ payment_status: txOrders.get(values[0]).payment_status }]);
        }
        if (text.includes('UPDATE public.cafe_orders SET status')) {
          const row = txOrders.get(values[0]);
          row.status = values[1];
          row.updated_at = new Date('2026-12-15T10:05:00Z');
          return pgResult([row]);
        }
        if (text.includes('account_customer_id') && text.includes('FROM public.cafe_orders o')) {
          const row = txOrders.get(values[0]);
          return pgResult(row ? [{
            ...row,
            account_customer_id: row.customer_id ? CUSTOMER_ID : null,
            account_staff_user_id: row.staff_id ? CAFE_ID : null,
          }] : []);
        }
        throw new Error(`Unexpected client query in Café order test: ${text}`);
      },
      release() {},
    };
    return client;
  };

  const app = express();
  app.locals.staffAuthorization = {
    signingKey: KEY,
    now: () => NOW,
    revocationRepository: { isRevoked: async () => false },
    identityRepository: { findEligibleStaff: async (userId) => identity(userId, userId === CAFE_ID ? 'CAFE_STAFF' : 'ADMIN') },
  };
  app.use(express.json());
  app.use('/api/cafe', cafeRoutes);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://localhost:${server.address().port}`;
  app.use('/api/staff', createOperationalStaffRouter({
    pool,
    origin: `http://localhost:${server.address().port}`,
    cafeOrderOperations: {
      controller: cafeOrderController,
      validators: cafeOrderValidators,
      validateRequest,
    },
  }));
});

after(async () => {
  pool.query = originalPoolQuery;
  pool.connect = originalPoolConnect;
  if (ORIGINAL_JWT_SECRET === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

function checkout() {
  return { checkoutKey: require('node:crypto').randomUUID(), paymentMethod: 'wallet',
    pickupAt: new Date(Date.now() + 3600000).toISOString() };
}

test('customer order creation prices multiple lines from current available menu data', async () => {
  const response = await fetch(`${baseUrl}/api/cafe/orders`, {
    method: 'POST',
    headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_A, quantity: 2 }, { menuItemId: ITEM_B, quantity: 1 }] }),
  });
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.data.total, 326.25);
  assert.equal(body.data.items.length, 2);
  assert.equal(body.data.items[0].unitPrice, 125.5);
  assert.equal(body.data.status, 'pending');
  assert.equal(body.data.paymentStatus, 'PENDING');
  assert.equal(body.data.orderNumber, '500');
  assert.doesNotMatch(capturedOrderInsert.sql.match(/INSERT INTO public\.cafe_orders\s*\(([\s\S]*?)\)\s*VALUES/i)[1], /order_number/);
  assert.equal(capturedOrderInsert.values[1], CUSTOMER_PROFILE_ID);
  assert.equal(capturedOrderInsert.values[6], 'PRE_ORDER');
  assert.equal(capturedOrderInsert.values[7], 'PENDING');
  assert.equal(capturedOrderInsert.values[8], 'wallet');
  assert.doesNotMatch(capturedOrderInsert.sql, /total_cost/);
  assert.doesNotMatch(capturedOrderInsert.sql, /NULL/);
  assert.equal(itemsByOrder.get([...orders.keys()][0])[0].name, 'Tea');
  assert.equal(itemsByOrder.get([...orders.keys()][0])[0].category_id, menu.get(ITEM_A).category_id);
  assert.equal(body.data.customerId, CUSTOMER_ID);
  assert.equal((await response.headers.get('cache-control')), 'no-store');
});

test('customer must authenticate and cannot retrieve another customer order', async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/cafe/orders/my`);
  assert.equal(unauthenticated.status, 401);
  const created = [...orders.values()][0];
  const mine = await fetch(`${baseUrl}/api/cafe/orders/my`, { headers: { authorization: `Bearer ${customerToken()}` } });
  assert.equal(mine.status, 200);
  assert.equal((await mine.json()).data[0].customerId, CUSTOMER_ID);
  const response = await fetch(`${baseUrl}/api/cafe/orders/${created.id}`, { headers: { authorization: `Bearer ${customerToken(OTHER_CUSTOMER_ID)}` } });
  assert.equal(response.status, 404);
  const own = await fetch(`${baseUrl}/api/cafe/orders/${created.id}`, { headers: { authorization: `Bearer ${customerToken()}` } });
  assert.equal(own.status, 200);
});

test('customer order validation rejects empty orders, malformed IDs, and invalid quantities', async () => {
  for (const items of [[], [{ menuItemId: 'bad', quantity: 1 }], [{ menuItemId: ITEM_A, quantity: 21 }]]) {
    const response = await fetch(`${baseUrl}/api/cafe/orders`, {
      method: 'POST', headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...checkout(), items }),
    });
    assert.equal(response.status, 400);
  }
  const timezoneLessPickup = await fetch(`${baseUrl}/api/cafe/orders`, {
    method: 'POST', headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_A, quantity: 1 }], pickupAt: '2026-12-15T11:00:00' }),
  });
  assert.equal(timezoneLessPickup.status, 400);
});

test('unavailable menu items prevent order creation', async () => {
  menu.get(ITEM_B).is_available = false;
  const response = await fetch(`${baseUrl}/api/cafe/orders`, {
    method: 'POST', headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_B, quantity: 1 }] }),
  });
  menu.get(ITEM_B).is_available = true;
  assert.equal(response.status, 409);
  menu.get(ITEM_B).is_available = true;
  menu.get(ITEM_B).deleted_at = new Date();
  const deleted = await fetch(`${baseUrl}/api/cafe/orders`, {
    method: 'POST', headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_B, quantity: 1 }] }),
  });
  menu.get(ITEM_B).deleted_at = null;
  assert.equal(deleted.status, 409);
  const missing = await fetch(`${baseUrl}/api/cafe/orders`, {
    method: 'POST', headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...checkout(), items: [{ menuItemId: 'ca11a000-0000-4000-8000-000000000003', quantity: 1 }] }),
  });
  assert.equal(missing.status, 409);
});

test('walk-in order uses the operational Staff cookie, real menu UUIDs, server prices, and starts accepted', async () => {
  const response = await fetch(`${baseUrl}/api/staff/cafe/orders/walk-in`, {
    method: 'POST', headers: operationalStaffHeaders(true),
    body: JSON.stringify({ customerName: 'Walk-in Guest', notes: 'No sugar', items: [{ menuItemId: ITEM_A, quantity: 1 }] }),
  });
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.equal(body.data.source, 'walk_in');
  assert.equal(body.data.status, 'accepted');
  assert.equal(body.data.staffId, CAFE_ID);
  assert.equal(capturedOrderInsert.values[2], STAFF_PROFILE_ID);
  assert.equal(capturedOrderInsert.values[6], 'WALK_IN');
  assert.equal(capturedOrderInsert.values[7], 'ACCEPTED');
  assert.doesNotMatch(capturedOrderInsert.sql, /total_cost|unit_cost/);
  assert.equal(body.data.customerName, 'Walk-in Guest');
});

test('Staff incoming queue is oldest first and history is most recently updated first', async () => {
  for (const customerName of ['Queue oldest', 'Queue newest']) {
    await fetch(`${baseUrl}/api/staff/cafe/orders/walk-in`, {
      method: 'POST', headers: operationalStaffHeaders(true),
      body: JSON.stringify({ customerName, items: [{ menuItemId: ITEM_A, quantity: 1 }] }),
    });
  }
  const incoming = await fetch(`${baseUrl}/api/staff/cafe/orders?bucket=incoming&limit=200`, {
    headers: operationalStaffHeaders(),
  });
  const incomingRows = (await incoming.json()).data;
  assert.ok(incomingRows.findIndex((order) => order.customerName === 'Queue oldest')
    < incomingRows.findIndex((order) => order.customerName === 'Queue newest'));
  assert.match(lastOrderListSql, /ORDER BY o\.created_at ASC, o\.order_number ASC/);
  assert.ok(lastOrderListValues.some((value) => Array.isArray(value) && value.includes('ACCEPTED')));

  const history = await fetch(`${baseUrl}/api/staff/cafe/orders?bucket=history&limit=200`, {
    headers: operationalStaffHeaders(),
  });
  assert.equal(history.status, 200);
  assert.match(lastOrderListSql, /ORDER BY o\.updated_at DESC, o\.order_number DESC/);
});

test('Staff order status updates enforce transitions and store status history', async () => {
  const row = [...orders.values()].find((order) => order.order_type === 'WALK_IN');
  const cancellation = await fetch(`${baseUrl}/api/staff/cafe/orders/${row.id}/status`, {
    method: 'PATCH', headers: operationalStaffHeaders(true),
    body: JSON.stringify({ status: 'cancelled' }),
  });
  assert.equal(cancellation.status, 403);
  assert.equal(row.status, 'ACCEPTED');

  const invalid = await fetch(`${baseUrl}/api/staff/cafe/orders/${row.id}/status`, {
    method: 'PATCH', headers: operationalStaffHeaders(true),
    body: JSON.stringify({ status: 'completed' }),
  });
  assert.equal(invalid.status, 409);
  const valid = await fetch(`${baseUrl}/api/staff/cafe/orders/${row.id}/status`, {
    method: 'PATCH', headers: operationalStaffHeaders(true),
    body: JSON.stringify({ status: 'preparing' }),
  });
  const validBody = await valid.json();
  assert.equal(valid.status, 200, JSON.stringify(validBody));
  assert.equal(validBody.data.status, 'preparing');
  assert.equal(historyByOrder.get(row.id).at(-1).changed_by, CAFE_ID);
  assert.equal(historyByOrder.get(row.id).at(-1).status, 'PREPARING');
});

test('legacy Bearer Staff routes are absent while Admin order reads remain protected', async () => {
  const noStaff = await fetch(`${baseUrl}/api/cafe/staff/orders`, { headers: { authorization: `Bearer ${staffToken}` } });
  const noAdmin = await fetch(`${baseUrl}/api/cafe/admin/orders`);
  assert.equal(noStaff.status, 404);
  assert.equal(noAdmin.status, 401);
  const staffHeaderIsRejected = await fetch(`${baseUrl}/api/staff/cafe/orders`, {
    headers: { ...operationalStaffHeaders(), authorization: `Bearer ${staffToken}` },
  });
  assert.equal(staffHeaderIsRejected.status, 403);
  const admin = await fetch(`${baseUrl}/api/cafe/admin/orders`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(admin.status, 200);
  const adminBody = await admin.json();
  assert.ok(Array.isArray(adminBody.data));
  const existing = [...orders.values()][0];
  const detail = await fetch(`${baseUrl}/api/cafe/admin/orders/${existing.id}`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(detail.status, 200);
  const promotions = await fetch(`${baseUrl}/api/cafe/admin/promotions`, { headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(promotions.status, 200);
  assert.deepEqual((await promotions.json()).data, []);
  const protectedPromotions = await fetch(`${baseUrl}/api/cafe/admin/promotions`);
  assert.equal(protectedPromotions.status, 401);
  const invalidPromotion = await fetch(`${baseUrl}/api/cafe/admin/promotions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Invalid promotion' }),
  });
  assert.equal(invalidPromotion.status, 400);
});

test('Admin promotion list, detail, create, update, and activation routes use the service contract', async () => {
  const originals = Object.fromEntries(['getPromotion', 'createPromotion', 'updatePromotion', 'setPromotionActive']
    .map((name) => [name, cafePromotionService[name]]));
  const id = 'ca110000-0000-4000-8000-000000000096';
  const requestBody = {
    name: 'Summer special', description: 'Sample', promoCode: 'SUMMER10',
    discountType: 'percentage', discountValue: '10.00',
    eligibilityScope: 'all_items', audienceType: 'all_customers',
    startsAt: '2026-12-01T00:00:00Z', endsAt: '2027-01-01T00:00:00Z',
    timezoneName: 'Asia/Colombo', maxRedemptions: 20, perCustomerLimit: 1,
    isActive: false, productIds: [], categoryIds: [], customerIds: [],
  };
  try {
    cafePromotionService.getPromotion = async (promotionId) => ({ id: promotionId, name: 'Summer special' });
    cafePromotionService.createPromotion = async (input) => ({ ...input, id });
    cafePromotionService.updatePromotion = async (promotionId, input) => ({ ...input, id: promotionId });
    cafePromotionService.setPromotionActive = async (promotionId, isActive) => ({ id: promotionId, isActive });

    const headers = { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' };
    const detail = await fetch(`${baseUrl}/api/cafe/admin/promotions/${id}`, { headers });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).data.id, id);

    const created = await fetch(`${baseUrl}/api/cafe/admin/promotions`, {
      method: 'POST', headers, body: JSON.stringify(requestBody),
    });
    assert.equal(created.status, 201);
    assert.equal((await created.json()).data.promoCode, 'SUMMER10');

    const updated = await fetch(`${baseUrl}/api/cafe/admin/promotions/${id}`, {
      method: 'PUT', headers, body: JSON.stringify({ ...requestBody, name: 'Updated special' }),
    });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).data.name, 'Updated special');

    const activated = await fetch(`${baseUrl}/api/cafe/admin/promotions/${id}/active`, {
      method: 'PATCH', headers, body: JSON.stringify({ isActive: true }),
    });
    assert.equal(activated.status, 200);
    assert.equal((await activated.json()).data.isActive, true);
  } finally {
    for (const [name, implementation] of Object.entries(originals)) {
      cafePromotionService[name] = implementation;
    }
  }
});

test('walk-in order item insertion failure rolls back through operational Staff routing', async () => {
  failItemInsert = true;
  const beforeCount = orders.size;
  const response = await fetch(`${baseUrl}/api/staff/cafe/orders/walk-in`, {
    method: 'POST', headers: operationalStaffHeaders(true),
    body: JSON.stringify({ customerName: 'Rollback Guest', items: [{ menuItemId: ITEM_A, quantity: 1 }] }),
  });
  failItemInsert = false;
  assert.equal(response.status, 503);
  assert.equal(orders.size, beforeCount);
  assert.equal(transactionLog.at(-1), 'ROLLBACK');
});

test('promotion redemption insertion failure rolls back the order and its items', async () => {
  const originalPrepare = cafePromotionService.prepareOrderPromotion;
  const originalRecord = cafePromotionService.recordOrderRedemption;
  const prepared = {
    promotion: {
      id: 'ca110000-0000-4000-8000-000000000099', name: 'Test offer', promo_code: 'TEST10',
      discount_type: 'percentage', discount_value: '10.00',
    },
    orderSubtotal: '125.50', eligibleSubtotal: '125.50', discountAmount: '12.55',
    finalTotal: '112.95', initialState: 'reserved',
  };
  cafePromotionService.prepareOrderPromotion = async () => prepared;
  cafePromotionService.recordOrderRedemption = async () => { throw new Error('fixture redemption insert failure'); };
  const beforeCount = orders.size;
  try {
    const response = await fetch(`${baseUrl}/api/cafe/orders`, {
      method: 'POST',
      headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_A, quantity: 1 }], promoCode: 'TEST10' }),
    });
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /fixture redemption insert failure/);
    assert.equal(orders.size, beforeCount);
    assert.equal(transactionLog.at(-1), 'ROLLBACK');
  } finally {
    cafePromotionService.prepareOrderPromotion = originalPrepare;
    cafePromotionService.recordOrderRedemption = originalRecord;
  }
});

test('customer promotion order stores the backend-calculated total and redemption snapshot atomically', async () => {
  const originalPrepare = cafePromotionService.prepareOrderPromotion;
  const prepared = {
    promotion: {
      id: 'ca110000-0000-4000-8000-000000000098', name: 'Test offer', promo_code: 'TEST10',
      discount_type: 'percentage', discount_value: '10.00',
    },
    orderSubtotal: '125.50', eligibleSubtotal: '125.50', discountAmount: '12.55',
    finalTotal: '112.95', initialState: 'reserved',
  };
  cafePromotionService.prepareOrderPromotion = async () => prepared;
  const beforeCount = orders.size;
  try {
    const response = await fetch(`${baseUrl}/api/cafe/orders`, {
      method: 'POST',
      headers: { authorization: `Bearer ${customerToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...checkout(), items: [{ menuItemId: ITEM_A, quantity: 1 }], promoCode: 'TEST10' }),
    });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.equal(body.data.total, 112.95);
    assert.equal(body.data.promotion.discountAmount, 12.55);
    assert.equal(body.data.promotion.redemptionState, 'reserved');
    assert.equal(orders.size, beforeCount + 1);
    const orderId = body.data.id;
    assert.equal(orders.get(orderId).total_amount, '112.95');
    assert.equal(redemptionsByOrder.get(orderId).promotion_name_snapshot, 'Test offer');
    assert.equal(redemptionsByOrder.get(orderId).promo_code_snapshot, 'TEST10');
    assert.equal(redemptionsByOrder.get(orderId).final_total, '112.95');
    assert.equal(transactionLog.at(-1), 'COMMIT');

    orders.get(orderId).payment_status = 'PAID'; // Simulate verified settlement before Staff acceptance.
    const accepted = await fetch(`${baseUrl}/api/staff/cafe/orders/${orderId}/status`, {
      method: 'PATCH', headers: operationalStaffHeaders(true),
      body: JSON.stringify({ status: 'accepted' }),
    });
    assert.equal(accepted.status, 200);
    assert.equal(redemptionsByOrder.get(orderId).redemption_state, 'redeemed');
    assert.ok(redemptionsByOrder.get(orderId).redeemed_at);
  } finally {
    cafePromotionService.prepareOrderPromotion = originalPrepare;
  }
});

test('walk-in promotion is recorded as immediately redeemed with the accepted order', async () => {
  const originalPrepare = cafePromotionService.prepareOrderPromotion;
  cafePromotionService.prepareOrderPromotion = async (_client, input) => {
    assert.equal(input.initialStatus, 'accepted');
    assert.equal(input.customerProfileId, null);
    return {
      promotion: {
        id: 'ca110000-0000-4000-8000-000000000097', name: 'General offer', promo_code: null,
        discount_type: 'fixed_amount', discount_value: '10.00',
      },
      orderSubtotal: '125.50', eligibleSubtotal: '125.50', discountAmount: '10.00',
      finalTotal: '115.50', initialState: 'redeemed',
    };
  };
  try {
    const response = await fetch(`${baseUrl}/api/staff/cafe/orders/walk-in`, {
      method: 'POST', headers: operationalStaffHeaders(true),
      body: JSON.stringify({
        customerName: 'Walk-in Promotion Guest', promoCode: 'GENERAL',
        items: [{ menuItemId: ITEM_A, quantity: 1 }],
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.equal(body.data.status, 'accepted');
    assert.equal(body.data.total, 115.5);
    assert.equal(body.data.promotion.redemptionState, 'redeemed');
    assert.equal(redemptionsByOrder.get(body.data.id).redemption_state, 'redeemed');
    assert.equal(transactionLog.at(-1), 'COMMIT');
  } finally {
    cafePromotionService.prepareOrderPromotion = originalPrepare;
  }
});

test('financial maintenance prevents Cafe checkout and cancellation before transaction entry', async () => {
  const prior = process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE;
  const before = transactionLog.length;
  process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE = 'true';
  try {
    for (const path of ['orders', 'orders/' + ITEM_A + '/payment', 'orders/' + ITEM_A + '/cancel']) {
      const result = await fetch(baseUrl + '/api/cafe/' + path, {
        method: 'POST', headers: { authorization: 'Bearer ' + customerToken() },
      });
      assert.equal(result.status, 503);
      assert.equal((await result.json()).code, 'FINANCIAL_MAINTENANCE');
    }
    const invalid = await fetch(baseUrl + '/api/cafe/payhere/notify', { method: 'POST' });
    assert.equal(invalid.status, 400);
    assert.equal(transactionLog.length, before);
  } finally {
    if (prior === undefined) delete process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE;
    else process.env.FITPOD_FINANCIAL_MAINTENANCE_MODE = prior;
  }
});
