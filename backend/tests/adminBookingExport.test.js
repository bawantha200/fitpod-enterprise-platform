const { fullPermissions } = require('../src/modules/staff/services/adminPolicy');
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const express = require('express');
const { createAdminBookingRouter } = require('../src/modules/booking-reporting/routes/adminBookingRoutes');
const { createAdminBookingController } = require('../src/modules/booking-reporting/controllers/adminBookingController');
const { createAdminBookingExportService, MAX_EXPORT_ROWS } = require('../src/modules/booking-reporting/services/adminBookingExportService');
const { createAdminBookingRepository } = require('../src/modules/booking-reporting/repositories/adminBookingRepository');
const { createAdminBookingCsv } = require('../src/modules/booking-reporting/utils/adminBookingExportCsv');
const errorMiddleware = require('../src/shared/http/errorMiddleware');

const basePath = '/api/admin/bookings';
const range = { dateType: 'createdAt', from: '2026-12-01', to: '2026-12-12' };
const asOf = '2026-12-12T07:30:00.123456Z';
const headers = { 'x-fixture-admin': 'yes' };
const sample = {
  id: 'b0000000-0000-4000-8000-000000000001',
  customerName: '山田, "නිමල්"\r\nSecond line',
  podName: 'Example Pod',
  createdAt: '2026-12-01 00:00:00.123456',
  sessionStart: '2026-12-13 08:30:00.000000',
  sessionEnd: '2026-12-13 09:30:00.000000',
  bookingType: 'SOLO',
  participantCount: 1,
  totalAmount: '2400.01',
  status: 'CONFIRMED',
  paymentStatus: 'COMPLETED',
  paymentMethod: 'WALLET',
  customerEmail: 'private@example.invalid',
  passcode: 'PRIVATE-ACCESS-PASS',
  gatewayTransactionId: 'PRIVATE-GATEWAY-REF',
};

const headerRow = '"Booking ID","Customer name","Pod name","Booked On (Asia/Colombo)","Session start (Asia/Colombo)","Session end (Asia/Colombo)","Booking type","Participant count","Total amount (LKR)","Booking status","Payment status","Payment method"';
const url = (path, query = range) => basePath + path + '?' + new URLSearchParams(query);

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return 'http://127.0.0.1:' + server.address().port;
}

function createApp(t, repository, guarded = true) {
  const app = express();
  const requireAdminAuth = guarded ? (req, res, next) => req.get('x-fixture-admin') === 'yes'
    ? (req.adminPermissions = fullPermissions, next()) : res.status(403).json({ success: false, message: 'Forbidden' }) : undefined;
  const controller = {
    ...createAdminBookingController(createAdminBookingExportService(repository)),
    details: () => assert.fail('Booking ID route captured an export route.'),
  };
  app.use(basePath, createAdminBookingRouter({ controller, requireAdminAuth }));
  app.use(errorMiddleware);
  return listen(t, app);
}

test('preview is count-only and uses both approved date types without downloading or generating CSV', async (t) => {
  const inputs = [];
  const host = await createApp(t, {
    getExportPreview: async (input) => {
      inputs.push(input);
      return { matching_count: '42', as_of: asOf };
    },
    getExportRecords: () => assert.fail('Preview retrieved rows.'),
  });
  for (const dateType of ['createdAt', 'sessionStart']) {
    const input = { ...range, dateType };
    const res = await fetch(host + url('/export/preview', input), { headers });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-disposition'), null);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), {
      success: true, message: 'Booking export preview retrieved successfully.',
      data: { ...input, timezone: 'Asia/Colombo', matchingCount: 42, format: 'CSV',
        exportable: true, maxRows: 10_000, asOf, reason: null },
    });
  }
  assert.deepEqual(inputs, [range, { ...range, dateType: 'sessionStart' }]);
});

test('preview identifies empty, exactly-at-limit, and excessive scopes', async (t) => {
  const counts = [0, MAX_EXPORT_ROWS, MAX_EXPORT_ROWS + 1];
  const host = await createApp(t, {
    getExportPreview: async () => ({ matching_count: String(counts.shift()), as_of: asOf }),
  });
  for (const [count, expected] of [[0, false], [10_000, true], [10_001, false]]) {
    const res = await fetch(host + url('/export/preview'), { headers });
    const { data } = await res.json();
    assert.equal(data.matchingCount, count);
    assert.equal(data.exportable, expected);
    assert.equal(data.reason === null, expected);
  }
});

test('both endpoints require exact query parameters and allow at most 366 inclusive calendar days', async (t) => {
  const host = await createApp(t, {
    getExportPreview: async () => ({ matching_count: '0', as_of: asOf }),
    getExportRecords: async () => ({ matching_count: '1', records: [sample] }),
  });
  const invalid = [
    {}, { from: range.from, to: range.to }, { dateType: range.dateType, to: range.to },
    { dateType: range.dateType, from: range.from }, { ...range, dateType: 'Booked Date' },
    { ...range, from: '2026-02-29' }, { ...range, from: '0000-01-01' },
    { ...range, from: '2026-12-15' }, { ...range, to: '2026-12-01T00:00:00Z' },
    { ...range, from: '2024-01-01', to: '2025-01-01' },
    { ...range, podId: 'unapproved' }, { ...range, page: '2' }, { ...range, q: 'name' },
    { ...range, sort: 'createdAt' }, { ...range, status: 'PENDING' }, { ...range, columns: 'email' },
    { ...range, filename: 'other.csv' }, { ...range, from: "2026-12-01' OR '1'='1" },
  ];
  for (const path of ['/export/preview', '/export.csv']) {
    for (const query of invalid) {
      const res = await fetch(host + url(path, query), { headers });
      assert.equal(res.status, 400, JSON.stringify(query));
      assert.equal(res.headers.get('content-disposition'), null);
      assert.equal((await res.json()).success, false);
    }
    const duplicate = await fetch(host + url(path) + '&from=2026-12-02', { headers });
    assert.equal(duplicate.status, 400);
    const valid = await fetch(host + url(path, { ...range, from: '2024-01-01', to: '2024-12-31' }), { headers });
    assert.equal(valid.status, 200);
  }
});

test('download sets approved headers and filenames while keeping the report in memory', async (t) => {
  const host = await createApp(t, {
    getExportPreview: () => assert.fail('Download depends on a preview request.'),
    getExportRecords: async (input, limit) => {
      assert.equal(limit, MAX_EXPORT_ROWS);
      assert.deepEqual({ from: input.from, to: input.to }, { from: range.from, to: range.to });
      return { matching_count: '1', records: [sample] };
    },
  });
  const rejectDiskOutput = () => assert.fail('CSV download attempted to write a file.');
  for (const method of ['writeFile', 'writeFileSync', 'createWriteStream', 'mkdtemp', 'mkdtempSync']) {
    t.mock.method(fs, method, rejectDiskOutput);
  }
  t.mock.method(fs.promises, 'writeFile', rejectDiskOutput);
  t.mock.method(fs.promises, 'mkdtemp', rejectDiskOutput);
  for (const [dateType, filename] of [['createdAt', 'booked-date'], ['sessionStart', 'session-date']]) {
    const res = await fetch(host + url('/export.csv', { ...range, dateType }), { headers });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^text\/csv; charset=utf-8$/i);
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="fitpod-bookings-${filename}-2026-12-01-to-2026-12-12.csv"`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
    assert.equal(bytes.toString('utf8'), createAdminBookingCsv([sample]));
  }
});

test('download gates on its own snapshot, including stale preview and sanitized failures', async (t) => {
  const downloads = [
    { matching_count: '0', records: [] },
    { matching_count: '10001', records: [] },
    { matching_count: '2', records: [sample] },
  ];
  const host = await createApp(t, {
    getExportPreview: async () => ({ matching_count: '1', as_of: asOf }),
    getExportRecords: async () => {
      if (downloads.length === 0) throw new Error('PRIVATE SQL connection details');
      return downloads.shift();
    },
  });
  const preview = await fetch(host + url('/export/preview'), { headers });
  assert.equal((await preview.json()).data.exportable, true);
  for (const [status, message] of [
    [422, /no bookings/i], [422, /smaller date range/i],
    [500, /unable to download/i], [500, /unable to download/i],
  ]) {
    const res = await fetch(host + url('/export.csv'), { headers });
    assert.equal(res.status, status);
    assert.equal(res.headers.get('content-disposition'), null);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.match(body.message, message);
    assert.doesNotMatch(JSON.stringify(body), /PRIVATE SQL/);
  }
});

test('CSV allows only approved columns, uses exact decimals and round-trips quoting and Unicode', () => {
  const soloRow = `"${sample.id}","山田, ""නිමල්""\r\nSecond line","Example Pod","2026-12-01 00:00:00.123456","2026-12-13 08:30:00.000000","2026-12-13 09:30:00.000000","Individual","1","2400.01","Confirmed","Paid","FitPod Wallet"`;
  const group = { ...sample, bookingType: 'SHARED', participantCount: null, paymentMethod: 'PAYHERE', status: 'CANCELLED' };
  const csv = createAdminBookingCsv([sample, group]);
  assert.equal(csv, '\uFEFF' + headerRow + '\r\n' + soloRow + '\r\n' +
    soloRow.replace('"Individual","1"', '"Group",""').replace('"Confirmed","Paid","FitPod Wallet"', '"Cancelled","Paid","PayHere"') + '\r\n');
  assert.doesNotMatch(csv, /customerEmail|private@example.invalid|PRIVATE-|passcode|gatewayTransactionId/);
  assert.ok(createAdminBookingCsv([{ ...sample, paymentMethod: null }]).endsWith('"Confirmed","Paid",""\r\n'));
});

test('CSV neutralizes formula operators and leading control characters without altering numeric cells', () => {
  for (const prefix of ['=', '+', '-', '@', '＝', '＋', '－', '＠', '\t', '\r', '\n',
    '  \t', ' \u0001\u200B=', '\uFEFF@', '\u0085+', '\u00A0-']) {
    const csv = createAdminBookingCsv([{ ...sample, customerName: prefix + '1', podName: prefix + '2' }]);
    assert.ok(csv.includes(`"'${prefix}1","'${prefix}2"`), JSON.stringify(prefix));
    assert.ok(csv.includes('"Individual","1","2400.01"'));
  }
  assert.throws(() => createAdminBookingCsv([{ ...sample, totalAmount: '=1+1' }]), /numeric/);
});

test('repository SQL binds dates and row limit and uses count-only preview and explicit export projection', async () => {
  const calls = [];
  const repo = createAdminBookingRepository({
    query: async (query) => { calls.push(query); return { rows: [{}] }; },
  });
  await repo.getExportPreview(range);
  await repo.getExportRecords({ ...range, dateType: 'sessionStart' }, MAX_EXPORT_ROWS);
  const [preview, download] = calls;
  assert.deepEqual(preview.values, [range.from, range.to]);
  assert.match(preview.text, /COUNT\(\*\).*FROM bookings b WHERE b\.deleted_at IS NULL/);
  assert.doesNotMatch(preview.text, /JOIN|payments|customer_profiles/);
  assert.match(preview.text, /b\.created_at >= \(\$1::date::timestamp AT TIME ZONE 'Asia\/Colombo'\)/);
  assert.deepEqual(download.values, [range.from, range.to, MAX_EXPORT_ROWS]);
  assert.match(download.text, /b\.start_time < \(\(\$2::date \+ 1\)::timestamp AT TIME ZONE 'Asia\/Colombo'\)/);
  assert.match(download.text, /WHERE t\.matching_count BETWEEN 1 AND \$3::bigint/);
  assert.match(download.text, /ORDER BY export_ids\.created_at DESC, export_ids\.id DESC/);
  assert.doesNotMatch(download.text, /SELECT \*|u\.email|password|passcode_hash|passcode_ciphertext/);
});

test('each export endpoint fails closed and the normal app requires an Admin bearer', async (t) => {
  const repository = {
    getExportPreview: () => assert.fail('Unauthorized preview reached the repository.'),
    getExportRecords: () => assert.fail('Unauthorized download reached the repository.'),
  };
  const unavailable = await createApp(t, repository, false);
  const guarded = await createApp(t, repository);
  const normal = await listen(t, require('../src/app'));
  for (const path of ['/export/preview', '/export.csv']) {
    const missing = await fetch(unavailable + url(path), { headers });
    assert.equal(missing.status, 503);
    assert.equal(missing.headers.get('cache-control'), 'no-store');
    const denied = await fetch(guarded + url(path));
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('cache-control'), 'no-store');
    const deniedByMainApp = await fetch(normal + url(path), { headers });
    assert.equal(deniedByMainApp.status, 401);
    assert.equal(deniedByMainApp.headers.get('cache-control'), 'no-store');
    // The customer router may match export.csv as a booking ID, but it has no public export.
    const customer = await fetch(normal + url(path).replace('/api/admin/', '/api/'), { headers });
    assert.ok([401, 404].includes(customer.status));
    assert.equal(customer.headers.get('content-disposition'), null);
  }
});
