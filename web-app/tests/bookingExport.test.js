import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { createServer } from 'vite';
import {
  bookingDatePresets, bookingDateTypes, defaultExportSelection, downloadMockBookingReport, prepareBookingExport,
} from '../src/admin/features/booking-management/models/bookingExport.js';
import { createBookingCsv } from '../src/admin/features/booking-management/models/bookingQueries.js';

const now = Date.parse('2026-12-11T18:30:00Z');
const row = (id, createdAt, sessionStart, extra = {}) => ({ id, createdAt, sessionStart, ...extra });
const bookings = [
  row('first', '2026-12-11T18:30:00Z', '2026-12-13T00:00:00Z', { status: 'CANCELLED', paymentStatus: 'COMPLETED' }),
  row('last', '2026-12-12T18:29:59.999Z', '2026-12-13T01:00:00Z'),
  row('yesterday', '2026-12-11T18:29:59.999Z', '2026-12-12T10:00:00Z', { status: 'CONFIRMED', paymentStatus: 'PENDING' }),
  row('tomorrow', '2026-12-12T18:30:00Z', '2026-12-13T11:00:00Z'),
];
const reportFor = (selection = {}) => prepareBookingExport(bookings, { ...defaultExportSelection, ...selection }, now);

test('export defaults to today by Booked Date in Colombo and includes both local midnight boundaries', () => {
  const report = reportFor();
  assert.equal(report.dateType, 'Booked Date');
  assert.equal(report.start, '2026-12-12');
  assert.equal(report.end, '2026-12-12');
  assert.deepEqual(report.records.map(({ id }) => id), ['last', 'first']);
  assert.equal(report.filename, 'fitpod-mock-bookings_booked-date_2026-12-12.csv');
  assert.deepEqual(reportFor({ dateType: 'sessionStart' }).records.map(({ id }) => id), ['yesterday']);
  assert.match(reportFor({ dateType: 'sessionStart' }).filename, /_session-date_/);
});

test('every export preset uses inclusive dates with a Monday week start', () => {
  const ranges = [
    ['today', '2026-12-12', '2026-12-12'],
    ['yesterday', '2026-12-11', '2026-12-11'],
    ['week', '2026-12-07', '2026-12-13'],
    ['month', '2026-12-01', '2026-12-31'],
    ['last30', '2026-11-13', '2026-12-12'],
    ['custom', '2026-12-11', '2026-12-12'],
  ];
  assert.deepEqual(bookingDatePresets.map(([key]) => key), ranges.map(([key]) => key));
  for (const [dateRange, startDate, endDate] of ranges) {
    const { start, end } = reportFor({ dateRange, startDate, endDate });
    assert.deepEqual([start, end], [startDate, endDate]);
  }
  assert.equal(reportFor({ dateRange: 'week' }).filename, 'fitpod-mock-bookings_booked-date_2026-12-07_to_2026-12-13.csv');
});

test('export validates custom endpoints and distinguishes invalid dates from valid empty ranges', () => {
  for (const [startDate, endDate] of [['', '2026-12-12'], ['2026-02-30', '2026-12-12'], ['2026-12-13', '2026-12-12']]) {
    const report = reportFor({ dateRange: 'custom', startDate, endDate });
    assert.ok(report.error);
    assert.deepEqual(report.records, []);
  }
  assert.ok(reportFor({ dateRange: 'all' }).error);
  assert.ok(reportFor({ dateType: 'unknown' }).error);
  const empty = reportFor({ dateRange: 'custom', startDate: '2026-12-01', endDate: '2026-12-02' });
  assert.equal(empty.error, undefined);
  assert.deepEqual(empty.records, []);
});

test('export scope ignores table filters and pagination and preserves protected CSV serialization', () => {
  const matches = Array.from({ length: 27 }, (_, index) => ({
    ...bookings[0],
    id: 'FP-' + index,
    customerName: '=1+"2"',
    customerEmail: 'private@example.com',
    accessPass: { passcode: 'SECRET' },
  }));
  const report = prepareBookingExport(matches, {
    ...defaultExportSelection, status: 'CONFIRMED', search: 'no matches', pageSize: 10, page: 2,
  }, now);
  assert.equal(report.records.length, 27);
  const csv = createBookingCsv(report.records);
  assert.match(csv, /"FP-26","'=1\+""2""","12 Dec 2026 at 00:00:00"/);
  assert.match(csv, /"Cancelled","Paid"/);
  assert.doesNotMatch(csv, /private@example\.com|SECRET/);
});

test('the download adapter uses the report filename and a CSV blob and releases its temporary URL', async (context) => {
  const report = reportFor();
  let blob;
  let clicked = 0;
  let revoked;
  let append;
  let removed = false;
  const link = {
    click() { clicked++; },
    remove() { removed = true; },
  };
  const documentStub = {
    createElement(tag) { assert.equal(tag, 'a'); return link; },
    body: { append(node) { append = node; } },
  };
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = documentStub;
  globalThis.window = { setTimeout(revoke) { revoke(); } };
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  context.mock.method(URL, 'createObjectURL', (file) => { blob = file; return 'blob:booking-report'; });
  context.mock.method(URL, 'revokeObjectURL', (url) => { revoked = url; });
  downloadMockBookingReport(report);
  assert.equal(clicked, 1);
  assert.equal(append, link);
  assert.equal(link.download, report.filename);
  assert.equal(link.href, 'blob:booking-report');
  assert.equal(revoked, link.href);
  assert.ok(removed);
  assert.equal(blob.type, 'text/csv;charset=utf-8');
  assert.equal(await blob.text(), createBookingCsv(report.records));
});

test('export dialog renders its preview, custom inputs, and disabled states through Vite', async () => {
  const vite = await createServer({ mode: 'test', appType: 'custom', server: { middlewareMode: true, hmr: false } });
  try {
    const { default: Dialog } = await vite.ssrLoadModule('/src/admin/features/booking-management/views/components/BookingExportDialog.jsx');
    const previewFor = (selection) => {
      const { records, ...report } = reportFor(selection);
      return { ...report, preview: report.error ? { status: 'idle' } : {
        status: 'ready', data: { matchingCount: records.length, exportable: Boolean(records.length), maxRows: 10_000 },
      } };
    };
    const render = (props) => renderToStaticMarkup(createElement(Dialog, {
      selection: defaultExportSelection, report: previewFor(), ...props,
    }));
    const regular = render();
    for (const [, label] of bookingDateTypes) assert.ok(regular.includes(label));
    assert.match(regular, /Export Preview.*Matching bookings.*>2<.*Asia\/Colombo/s);
    assert.match(regular, /regardless of reservation table filters or pagination/);
    const confirmationAttributes = (markup) => markup.match(/<button([^>]*)>(?:(?!<\/button>).)*(?:Confirm &amp; Export|Exporting…)/s)?.[1];
    assert.ok(confirmationAttributes(regular));
    assert.doesNotMatch(confirmationAttributes(regular), / disabled=/);
    const empty = render({ report: previewFor({ dateRange: 'custom', startDate: '2026-12-01', endDate: '2026-12-02' }) });
    assert.match(empty, /No bookings match this date range/);
    const custom = { ...defaultExportSelection, dateRange: 'custom', startDate: '2026-12-13', endDate: '2026-12-12' };
    const invalid = render({ selection: custom, report: previewFor(custom) });
    assert.match(invalid, /From Date.*To Date.*aria-invalid="true".*End date must be on or after/s);
    const capped = render({ report: { ...previewFor(), preview: { status: 'ready', data: { matchingCount: 10_001, exportable: false, maxRows: 10_000 } } } });
    assert.match(capped, /10,000 booking limit/);
    assert.match(render({ report: { ...previewFor(), preview: { status: 'error' } } }), /Retry export preview/);
    for (const blocked of [invalid, empty, capped, render({ exporting: true })]) {
      assert.match(confirmationAttributes(blocked), / disabled=/);
    }
  } finally {
    await vite.close();
  }
});
