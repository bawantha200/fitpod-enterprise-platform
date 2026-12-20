import assert from 'node:assert/strict';

const pod = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Reporting fixture pod' };
const id = 'b0000000-0000-4000-8000-000000000001';
const start = '2099-12-12T03:00:00Z';
const end = '2099-12-12T04:00:00Z';
const row = { id, podId: pod.id, podName: pod.name, customerName: 'Reporting Fixture Reservation',
  createdAt: '2026-12-12T00:00:00Z', sessionStart: start, sessionEnd: end, bookingType: 'SOLO',
  participantCount: 1, totalAmount: '5200.00', status: 'CONFIRMED', paymentStatus: 'COMPLETED' };
const csv = '\uFEFF"Booking ID","Total amount"\r\n"' + id + '","5200.00"\r\n';
const filename = 'fixture-bookings.csv';

export function mountBookingBrowserFixture(app, fromBackend) {
  const requireAdminAuth = fromBackend('./src/modules/staff/middleware/requireAdminAuth.js');
  const { createAdminBookingController } = fromBackend('./src/modules/booking-reporting/controllers/adminBookingController.js');
  const { createAdminBookingRouter } = fromBackend('./src/modules/booking-reporting/routes/adminBookingRoutes.js');
  const gate = Promise.withResolvers();
  const late = Promise.withResolvers();
  const observed = { summaries: 0, lists: [], calendars: [], previews: [], downloads: [] };
  app.get('/api/pods', (_, res) => res.json({ success: true, data: [pod] }));
  const controller = createAdminBookingController({
    async getSummary() {
      observed.summaries++;
      if (observed.summaries === 1) {
        await gate.promise;
        throw new Error('Fixture summary not available');
      }
      return { totalBookings: 11, upcomingBookings: 1, completedBookings: 3, pendingBookings: 4, cancelledBookings: 2, expiredBookings: 1 };
    },
    async listReservations(query) {
      observed.lists.push(query);
      if (query.q === 'slow') await late.promise;
      const empty = query.q === 'missing';
      const record = query.q === 'slow' ? { ...row, customerName: 'Outdated fixture response' } : row;
      return { items: empty ? [] : [record], filteredTotal: empty ? 0 : 11, page: query.page ?? 1, pageSize: query.pageSize ?? 10 };
    },
    async getDetails() {
      return { ...row, customer: { name: row.customerName, email: 'reporting@example.invalid' },
        durationMinutes: 60, podLocation: 'Colombo', payment: { method: 'WALLET', collectedAmount: '5200.00', evidenceStatus: 'VERIFIED' },
        accessPass: { effectiveStatus: 'SCHEDULED' }, refund: { evidenceStatus: 'NOT_APPLICABLE' }, participants: [] };
    },
    async getCalendar(query) {
      observed.calendars.push(query);
      const days = Array.from({ length: query.view === 'week' ? 7 : 1 }, (_, index) => {
        const date = new Date(Date.parse('2099-12-07') + index * 86_400_000).toISOString().slice(0, 10);
        return { date, operatingHours: [{ openTime: '05:00', closeTime: '23:00' }], operationallyAvailable: true,
          events: [{ ...row, effectiveState: 'CONFIRMED', sessionStart: start, sessionEnd: end }],
          cleaningWindows: [{ description: 'Scheduled fixture cleaning', startTime: start, endTime: end }],
          changeoverBuffers: [], unavailableIntervals: [{ startTime: start, endTime: end }],
          availableSlots: [{ durationMinutes: 90, slots: [{ startTime: start, endTime: '2099-12-12T04:30:00Z' }] }],
        };
      });
      return { pod, days, timezone: 'Asia/Colombo', settings: { changeoverDurationMinutes: 10, holdDurationMinutes: 5 } };
    },
    async previewExport(query) {
      observed.previews.push(query);
      const matchingCount = query.dateType === 'sessionStart' ? 0 : 2;
      return { matchingCount, exportable: matchingCount > 0, maxRows: 10_000 };
    },
    async downloadExport(query) {
      observed.downloads.push(query);
      return { filename, csv };
    },
  });
  app.use('/api/admin/bookings', createAdminBookingRouter({ requireAdminAuth, controller }));
  app.use('/api/admin/bookings', fromBackend('./src/shared/http/errorMiddleware.js'));
  return { observed, releaseSummary: gate.resolve, releaseLate: late.resolve };
}

export async function checkBookingBrowser({ evaluate, clickText, waitForText, assertWidths, waitFor }, fixture) {
  const { observed, releaseSummary, releaseLate } = fixture;
  const setValue = (selector, value, type = 'change') => evaluate(`(${((css, next, eventName) => {
    const element = document.querySelector(css);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, next);
    element.dispatchEvent(new Event(eventName, { bubbles: true }));
  }).toString()})(${JSON.stringify(selector)}, ${JSON.stringify(value)}, ${JSON.stringify(type)})`);
  await waitForText('Reporting Fixture Reservation');
  await waitForText('Loading booking summary');
  releaseSummary();
  await waitForText('Could not load booking summary');
  await clickText('Retry booking summary');
  await waitFor(() => evaluate('document.querySelector("[aria-label=\\"Booking summary\\"]")?.innerText.includes("11")'), 'Summary retry did not update cards');
  await waitForText('Scheduled fixture cleaning');
  await waitForText('Available slots');
  await assertWidths();
  await evaluate('document.querySelector("[aria-label=\\"Next page\\"]").click()');
  await waitFor(() => observed.lists.some(options => options.page === 2), 'Pagination did not reach the server');
  await waitForText('Page 2 of 2');
  await setValue('input[type=search]', 'slow', 'input');
  await waitFor(() => observed.lists.some(query => query.q === 'slow'), 'Earlier search did not reach the server');
  await setValue('input[type=search]', 'missing', 'input');
  await waitForText('No reservations match your filters');
  releaseLate();
  assert.ok(observed.lists.some(query => query.q === 'missing' && query.page === 1));
  assert.equal(await evaluate('document.body.innerText.includes("Outdated fixture response")'), false);
  await clickText('Clear All Filters');
  await waitForText('View Details');
  await clickText('Booked On');
  await waitFor(() => observed.lists.some(query => query.sort === 'createdAt' && query.direction === 'asc'), 'Sort did not reach the server');
  await waitForText('View Details');
  await clickText('View Details');
  await waitForText('reporting@example.invalid');
  await waitForText('Reporting fixture pod');
  await assertWidths();
  await evaluate('document.querySelector("[aria-label=\\"Close booking details\\"]").click()');
  await clickText('Week');
  await waitFor(() => observed.calendars.some(query => query.view === 'week' && query.podId === pod.id), 'Week calendar did not request the selected pod');
  await waitFor(() => evaluate('Boolean(document.querySelector("[aria-label=\\"Scrollable week schedule\\"]"))'), 'Week calendar did not render');
  await assertWidths();
  await clickText('Export Bookings');
  await waitFor(() => evaluate('document.querySelector("#booking-export-dialog dd:nth-of-type(3)")?.textContent === "2"'), 'Export preview count missing');
  await setValue('#booking-export-dialog select', 'sessionStart');
  await waitForText('No bookings match this date range');
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#booking-export-dialog button")).find(b => b.textContent.includes("Confirm & Export")).disabled'), true);
  await setValue('#booking-export-dialog select', 'createdAt');
  await waitFor(() => evaluate('!Array.from(document.querySelectorAll("#booking-export-dialog button")).find(b => b.textContent.includes("Confirm & Export")).disabled'), 'Export confirmation stayed disabled');
  assert.equal(observed.downloads.length, 0);
  await assertWidths();
  await evaluate(`(() => {
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => { void blob.text().then(text => { window.fixtureCsv = text; }); return create(blob); };
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return click.call(this);
      window.fixtureCsvFilename = this.download;
      HTMLAnchorElement.prototype.click = click;
      URL.createObjectURL = create;
    };
  })()`);
  await clickText('Confirm & Export');
  await waitFor(() => evaluate('Boolean(window.fixtureCsv)'), 'CSV download did not reach the browser');
  assert.equal(await evaluate('window.fixtureCsvFilename'), filename);
  assert.equal(await evaluate('window.fixtureCsv'), csv.slice(1));
  assert.equal(observed.downloads.length, 1);
  console.log('Booking reporting UI verified in Chrome with authenticated fixture responses at 320, 390, 768, 1024 and 1440px.');
}
