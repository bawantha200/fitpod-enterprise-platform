const { fullPermissions } = require('../src/modules/staff/services/adminPolicy');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const express = require('express');
const { createAdminBookingController } = require('../src/modules/booking-reporting/controllers/adminBookingController');
const { createAdminBookingRepository } = require('../src/modules/booking-reporting/repositories/adminBookingRepository');
const { createAdminBookingRouter } = require('../src/modules/booking-reporting/routes/adminBookingRoutes');
const { createAdminBookingService } = require('../src/modules/booking-reporting/services/adminBookingService');
const errorMiddleware = require('../src/shared/http/errorMiddleware');

const podId = 'c0000000-0000-4000-8000-000000000001';
const basePath = '/api/admin/bookings';

async function startApp(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return 'http://127.0.0.1:' + server.address().port;
}

function testRouter(t, options) {
  const app = express();
  app.use(basePath, createAdminBookingRouter(options));
  app.use(errorMiddleware);
  return startApp(t, app);
}

// This header is interpreted exclusively by the authorization double in these tests.
const testAdminGate = (req, res, next) => req.get('x-test-booking-admin') === 'approved'
  ? (req.adminPermissions = fullPermissions, next())
  : res.status(403).json({ success: false, message: 'Forbidden' });
const adminHeaders = { 'x-test-booking-admin': 'approved' };

test('dashboard reads require the booking grant independently of payment access', async t => {
  const dashboard = { statuses: { COMPLETED: 1 } };
  const calls = [];
  const base = await testRouter(t, {
    requireAdminAuth(req, _res, next) {
      req.adminPermissions = new Set(['admin.portal.full_access', req.get('x-fixture-grant')]);
      next();
    },
    controller: createAdminBookingController({
      getGymDashboard(filters) { calls.push(filters); return dashboard; },
      listGymDashboardRecent(filters) { calls.push(filters); return []; },
    }),
  });
  for (const suffix of ['/dashboard', '/dashboard/recent']) {
    const url = base + basePath + suffix + '?from=2026-12-12&to=2026-12-12';
    const denied = await fetch(url, { headers: { 'x-fixture-grant': 'admin.payments.read' } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('cache-control'), 'no-store');
    const accepted = await fetch(url, { headers: { 'x-fixture-grant': 'admin.bookings.read' } });
    assert.equal(accepted.status, 200);
    assert.deepEqual((await accepted.json()).data, suffix.endsWith('/recent') ? [] : dashboard);
  }
  assert.deepEqual(calls, Array.from({ length: 2 }, () => ({ from: '2026-12-12', to: '2026-12-12' })));
});

test('the router fails closed without a callable authorization dependency', async (t) => {
  const controller = {
    summary: () => assert.fail('summary handler must stay inaccessible'),
    list: () => assert.fail('list handler must stay inaccessible'),
  };
  for (const requireAdminAuth of [undefined, false, {}]) {
    const base = await testRouter(t, { requireAdminAuth, controller });
    for (const path of [basePath, basePath + '/summary', basePath + '/' + podId]) {
      const res = await fetch(base + path, { headers: adminHeaders });
      assert.equal(res.status, 503);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal((await res.json()).success, false);
    }
  }
});

test('the injected guard controls access before validation and allowed requests use the response envelope', async (t) => {
  const calls = [];
  const service = createAdminBookingService({
    async getSummary(input) {
      calls.push(input);
      return {
        total_bookings: '3', upcoming_bookings: '1', completed_bookings: '0',
        pending_bookings: '1', cancelled_bookings: '0', expired_bookings: '0',
        as_of: '2026-12-12T03:00:00.123456Z',
      };
    },
    async listReservations(input) {
      calls.push(input);
      return { filtered_total: '0', items: [] };
    },
  });
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate, controller: createAdminBookingController(service),
  });
  const denied = await fetch(base + basePath + '?page=invalid');
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('cache-control'), 'no-store');
  assert.deepEqual(calls, []);

  const summary = await fetch(base + basePath + '/summary?podId=' + podId + '&q=irrelevant&page=999', { headers: adminHeaders });
  assert.equal(summary.status, 200);
  assert.equal(summary.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await summary.json(), {
    success: true, message: 'Booking summary retrieved successfully.',
    data: {
      totalBookings: 3, upcomingBookings: 1, completedBookings: 0,
      pendingBookings: 1, cancelledBookings: 0, expiredBookings: 0,
      asOf: '2026-12-12T03:00:00.123456Z',
    },
  });
  const list = await fetch(base + basePath, { headers: adminHeaders });
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).data, { items: [], filteredTotal: 0, page: 1, pageSize: 10 });
  assert.deepEqual(calls, [{ podId }, { page: 1, pageSize: 10 }]);
});

test('list validation forwards the supported combined filters and normalizes search and pagination', async (t) => {
  const calls = [];
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate,
    controller: createAdminBookingController({
      async listReservations(query) {
        calls.push(query);
        return { items: [], page: query.page, pageSize: query.pageSize, filteredTotal: 0 };
      },
    }),
  });
  const query = new URLSearchParams({
    podId, q: '  Example Test  ', dateType: 'sessionStart', from: '2024-02-29', to: '2024-02-29',
    status: 'CONFIRMED', bookingType: 'SHARED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET',
    sort: 'totalAmount', direction: 'asc', page: '2', pageSize: '25',
  });
  const res = await fetch(base + basePath + '?' + query, { headers: adminHeaders });
  assert.equal(res.status, 200);
  assert.deepEqual(calls[0], { ...Object.fromEntries(query), q: 'Example Test', page: 2, pageSize: 25 });
});

test('invalid UUID, enum, sort, pagination, date, duplicate and search inputs are rejected', async (t) => {
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate,
    controller: createAdminBookingController({
      getSummary: () => assert.fail('invalid summary reached service'),
      listReservations: () => assert.fail('invalid list reached service'),
    }),
  });
  const invalid = [
    ['podId=bad-id', 'podId'], ['q=' + 'x'.repeat(201), 'q'], ['q=x&q=y', 'q'], ['q=%00', 'q'],
    ['dateType=bookedOn', 'dateType'], ['from=2026-02-29', 'from'], ['from=0000-01-01', 'from'],
    ['from=2026-12-13&to=2026-12-12', 'to'], ['to=2026-12-12T00%3A00Z', 'to'],
    ['status=ACTIVE', 'status'], ['bookingType=GROUP', 'bookingType'], ['paymentStatus=SUCCESS', 'paymentStatus'],
    ['paymentMethod=MIXED', 'paymentMethod'], ['sort=total_amount', 'sort'], ['direction=DESC+NULLS+FIRST', 'direction'],
    ['page=0', 'page'], ['page=1.2', 'page'], ['page=9007199254740992', 'page'],
    ['pageSize=20', 'pageSize'], ['pageSize=10&pageSize=25', 'pageSize'],
  ];
  for (const [query, field] of invalid) {
    const res = await fetch(base + basePath + '?' + query, { headers: adminHeaders });
    assert.equal(res.status, 400, query);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.errors[0].field, field);
  }
  const summary = await fetch(base + basePath + '/summary?podId=invalid', { headers: adminHeaders });
  assert.equal(summary.status, 400);
});

test('database errors use a generic response without query text or credentials', async (t) => {
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate,
    controller: createAdminBookingController({
      async listReservations() { throw new Error('SQL dump with database credentials'); },
    }),
  });
  const res = await fetch(base + basePath, { headers: adminHeaders });
  assert.equal(res.status, 500);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { success: false, message: 'Unable to retrieve reservations.' });
});

test('the normal application requires an Admin bearer on reporting routes and exposes no public alias', async (t) => {
  const base = await startApp(t, require('../src/app'));
  for (const suffix of ['', '/summary', '/' + podId, '/calendar', '/export/preview', '/export.csv']) {
    const response = await fetch(base + basePath + suffix, { headers: adminHeaders });
    assert.equal(response.status, 401, suffix);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).data.code, 'STAFF_AUTH_REQUIRED');
  }
  for (const path of ['/api/bookings/summary', '/api/bookings/reservations']) {
    const response = await fetch(base + path);
    assert.ok([401, 404].includes(response.status), path);
    assert.equal((await response.json()).success, false);
  }
});

test('booking details validate the UUID behind the Admin guard and use the normal response envelope', async (t) => {
  const calls = [];
  const found = { id: podId, bookingType: 'SOLO', participants: [] };
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate,
    controller: createAdminBookingController({
      async getDetails(id) {
        calls.push(id);
        return id === podId ? found : null;
      },
    }),
  });
  const denied = await fetch(base + basePath + '/invalid');
  assert.equal(denied.status, 403);
  const invalid = await fetch(base + basePath + '/invalid', { headers: adminHeaders });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).errors[0].field, 'bookingId');
  assert.deepEqual(calls, []);
  const missingId = 'c0000000-0000-4000-8000-000000000009';
  const missing = await fetch(base + basePath + '/' + missingId, { headers: adminHeaders });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.equal((await missing.json()).message, 'Booking not found.');
  const res = await fetch(base + basePath + '/' + podId, { headers: adminHeaders });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), {
    success: true, message: 'Booking details retrieved successfully.', data: found,
  });
  assert.deepEqual(calls, [missingId, podId]);
});

test('booking details hide database errors and query text', async (t) => {
  const base = await testRouter(t, {
    requireAdminAuth: testAdminGate,
    controller: createAdminBookingController({
      async getDetails() { throw new Error('Internal SQL with private connection details'); },
    }),
  });
  const res = await fetch(base + basePath + '/' + podId, { headers: adminHeaders });
  assert.equal(res.status, 500);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { success: false, message: 'Unable to retrieve booking details.' });
});

test('booking details use a single bound SELECT with explicit safe projections and no write locks', async () => {
  const queries = [];
  const repo = createAdminBookingRepository({
    async query(sql, values) {
      queries.push({ sql, values });
      return { rows: [] };
    },
  });
  assert.equal(await repo.getDetails(podId), null);
  assert.equal(queries.length, 1);
  const [{ sql, values }] = queries;
  assert.deepEqual(values, [podId]);
  assert.ok(!sql.includes(podId));
  assert.match(sql, /WHERE id = \$1::uuid AND deleted_at IS NULL/);
  assert.match(sql, /statement_timestamp\(\)/);
  assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|FOR SHARE)\b|select\s+\*/i);
  assert.doesNotMatch(sql, /passcode_(?:ciphertext|hash|iv|auth_tag)|password_hash|merchant_order_id|request_fingerprint|\.payload/);
});

test('repository binds search, date, enum, pod and page values and only orders by approved SQL fragments', async () => {
  const queries = [];
  const repo = createAdminBookingRepository({
    async query(statement, values) {
      queries.push(typeof statement === 'string' ? { text: statement, values } : statement);
      return { rows: [{ filtered_total: '0', items: [] }] };
    },
  });
  const search = "O'Brien%_\\";
  await repo.listReservations({
    podId, q: search, dateType: 'sessionStart', from: '2026-12-12', to: '2026-12-13',
    status: 'CONFIRMED', bookingType: 'SHARED', paymentStatus: 'COMPLETED', paymentMethod: 'WALLET',
    sort: 'totalAmount', direction: 'asc', page: 2, pageSize: 25,
  });
  const [list] = queries;
  assert.deepEqual(list.values, [
    podId, search, '2026-12-12', '2026-12-13', 'CONFIRMED', 'SHARED', 'COMPLETED', 'WALLET', 25, 25,
  ]);
  assert.ok(!list.text.includes(search));
  assert.match(list.text, /b\.total_amount AS sort_value/);
  assert.match(list.text, /ORDER BY sort_value ASC, id ASC/);
  assert.match(list.text, /SELECT COUNT\(\*\) FROM filtered/);
  assert.match(list.text, /b\.start_time < \(\(\$4::date \+ 1\)::timestamp AT TIME ZONE 'Asia\/Colombo'\)/);
  assert.match(list.text, /verified_payment\.payment_method = \$8/);
  assert.doesNotMatch(list.text, /passcode_(ciphertext|hash|iv|auth_tag)|password_hash|merchant_order_id|booking_payment_refunds/);

  await repo.listReservations({ sort: 'toString', direction: 'untrusted', page: 1, pageSize: 10 });
  assert.match(queries[1].text, /b\.created_at AS sort_value/);
  assert.match(queries[1].text, /ORDER BY sort_value DESC, id DESC/);
  await repo.getSummary({ podId });
  assert.deepEqual(queries[2].values, [podId]);
  assert.match(queries[2].text, /WHERE deleted_at IS NULL AND pod_id = \$1::uuid/);
  assert.match(queries[2].text, /start_time > statement_timestamp\(\)/);
});
