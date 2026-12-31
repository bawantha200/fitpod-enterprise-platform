import assert from 'node:assert/strict';
import { addDays, dateKey, startOfWeek } from '../../src/admin/features/booking-management/models/bookingDates.js';

const pod = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Colombo FitPod', status: 'AVAILABLE' };
const id = 'b0000000-0000-4000-8000-000000000001';
const start = '2099-12-12T03:00:00Z';
const end = '2099-12-12T04:00:00Z';
const row = { id, podId: pod.id, podName: pod.name, customerName: 'Amaya Perera',
  createdAt: '2026-12-12T00:00:00Z', sessionStart: start, sessionEnd: end, bookingType: 'SHARED',
  participantCount: 2, totalAmount: '5200.00', status: 'CONFIRMED', paymentStatus: 'COMPLETED' };
const rows = [row, ...['Kavindu Silva', 'Nethmi Fernando', 'Dinuka Jayasinghe', 'Sahan De Silva',
  'Anjali Rodrigo', 'Lakshan Dias', 'Ishara Bandara', 'Tharushi Gamage', 'Ravindu Wijesinghe', 'Malini Hettiarachchi']
  .map((customerName, index) => ({
    ...row, id: 'b000000' + (index + 1).toString(16) + '-0000-4000-8000-000000000001', customerName,
    bookingType: index % 3 ? 'SOLO' : 'SHARED', participantCount: index % 3 ? 1 : 3,
    totalAmount: index % 3 ? '2600.00' : '7800.00', sessionStart: addDays('2099-12-12', index + 1) + 'T03:00:00Z',
    sessionEnd: addDays('2099-12-12', index + 1) + 'T04:00:00Z',
    status: index === 7 ? 'PENDING' : ['COMPLETED', 'PENDING', 'CANCELLED', 'EXPIRED'][index % 4],
    paymentStatus: index % 4 === 0 ? 'COMPLETED' : 'PENDING',
  }))];
const csv = '\uFEFF"Booking ID","Total amount"\r\n"' + id + '","5200.00"\r\n';
const filename = 'fixture-bookings.csv';

export function mountBookingBrowserFixture(app, fromBackend, guard) {
  const requireAdminAuth = guard ?? fromBackend('./src/modules/staff/middleware/requireAdminAuth.js');
  const { createAdminBookingController } = fromBackend('./src/modules/booking-reporting/controllers/adminBookingController.js');
  const { createAdminBookingRouter } = fromBackend('./src/modules/booking-reporting/routes/adminBookingRoutes.js');
  const gate = Promise.withResolvers();
  const late = Promise.withResolvers();
  const observed = { summaries: 0, lists: [], calendars: [], details: 0, previews: [], downloads: [] };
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
      const filtered = query.q === 'slow' ? [{ ...row, customerName: 'Outdated fixture response' }]
        : query.q === 'missing' ? [] : rows.filter(record => !query.status || record.status === query.status);
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 10;
      return { items: filtered.slice((page - 1) * pageSize, page * pageSize), filteredTotal: filtered.length, page, pageSize };
    },
    async getDetails() {
      observed.details++;
      return { ...row, customer: { name: row.customerName, email: 'reporting@example.invalid' },
        durationMinutes: 60, podLocation: 'Colombo', payment: { method: 'WALLET', collectedAmount: '5200.00', evidenceStatus: 'VERIFIED',
          records: [{ id: 'c0000000-0000-4000-8000-000000000001', method: 'WALLET', amount: '5200.00', paidAt: '2026-12-12T00:10:00Z' }] },
        accessPass: { effectiveStatus: 'SCHEDULED' }, refund: { evidenceStatus: 'NOT_APPLICABLE' },
        participants: [{ id: 'organizer', name: row.customerName, role: 'ORGANIZER', participationStatus: 'PAID', agreedAmount: '2600.00', collectedAmount: '2600.00' },
          { id: 'participant', name: 'Ishara Bandara', role: 'MEMBER', participationStatus: 'PAID', agreedAmount: '2600.00', collectedAmount: '2600.00' }] };
    },
    async getCalendar(query) {
      observed.calendars.push(query);
      const days = Array.from({ length: query.view === 'week' ? 7 : 1 }, (_, index) => {
        const date = addDays(query.view === 'week' ? startOfWeek(query.date) : query.date, index);
        const onDay = clock => date + 'T' + clock + ':00+05:30';
        const events = [{ ...row, effectiveState: 'CONFIRMED', sessionStart: onDay('08:30'), sessionEnd: onDay('09:30'),
          occupiedUntil: onDay('09:40'), cleaningBufferMinutes: 10 },
        { ...rows[2], effectiveState: 'ACTIVE_HOLD', sessionStart: onDay('10:30'), sessionEnd: onDay('11:30') }];
        const blocks = [
          ['closed', '00:00', '06:30'], ['available', '06:30', '07:30'], ['cleaning', '07:30', '08:00'],
          ['group', '08:30', '09:30', row.id], ['buffer', '09:30', '09:40'], ['blocked', '10:00', '10:30'],
          ['hold', '10:30', '11:30', rows[2].id], ['available', '12:30', '15:00'],
        ];
        return { date, operatingHours: [{ openTime: '05:00', closeTime: '23:00' }], operationallyAvailable: true, events,
          timetable: { confirmedCount: 1, activeHoldCount: 1, availableMinutes: 210, scheduledCleaningMinutes: 30,
            configuredBufferMinutes: 10, periods: blocks.map(([kind, first, last, bookingId]) => ({
              kind, startTime: onDay(first), endTime: onDay(last), bookingId,
            })) },
          cleaningWindows: [{ description: 'Scheduled fixture cleaning', startTime: onDay('07:30'), endTime: onDay('08:00') }],
          changeoverBuffers: [{ startTime: onDay('09:30'), endTime: onDay('09:40') }],
          unavailableIntervals: [{ startTime: onDay('10:00'), endTime: onDay('10:30') }],
          availableSlots: [{ durationMinutes: 90, slots: [{ startTime: onDay('12:30'), endTime: onDay('14:00') }] }],
        };
      });
      return { pod, days, asOf: new Date().toISOString(), timezone: 'Asia/Colombo',
        settings: { changeoverDurationMinutes: 10, holdDurationMinutes: 5 } };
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

export async function checkBookingBrowser({ evaluate, clickText, waitForText, assertWidths, waitFor, capture, send }, fixture) {
  const { observed, releaseSummary, releaseLate } = fixture;
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const setValue = (selector, value, type = 'change') => evaluate(`(${((css, next, eventName) => {
    const element = document.querySelector(css);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value').set.call(element, next);
    element.dispatchEvent(new Event(eventName, { bubbles: true }));
  }).toString()})(${JSON.stringify(selector)}, ${JSON.stringify(value)}, ${JSON.stringify(type)})`);
  await waitForText('Amaya Perera');
  await waitForText('Loading booking summary');
  releaseSummary();
  await waitForText('Could not load booking summary');
  await clickText('Retry booking summary');
  await waitFor(() => evaluate(`document.querySelector('[aria-label="Booking summary"]')?.innerText.includes("11")`), 'Summary retry did not update cards');
  assert.equal(observed.calendars.length, 0);
  assert.deepEqual(await evaluate(`(() => {
    const cards = [...document.querySelectorAll('[aria-label="Booking summary"] button')];
    return [cards.length, new Set(cards.map(card => card.offsetTop)).size];
  })()`), [6, 1]);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('[aria-label="Booking summary"]'), '::-webkit-scrollbar').height`), '5px');
  await capture?.('01-list');
  await assertWidths();
  assert.ok(await evaluate(`(() => {
    const table = document.querySelector('[aria-label="Scrollable reservations table"]');
    return table.scrollWidth <= table.clientWidth;
  })()`));

  await click('[aria-label="Booking summary"] button:nth-child(4)');
  await waitFor(() => observed.lists.at(-1)?.status === 'PENDING', 'Summary card did not set booking status');
  await clickText('Filters');
  await waitForText('Advanced Filters');
  const form = '#booking-filter-controls';
  assert.equal(await evaluate(`document.querySelector('#booking-filter-controls [aria-label="Booking status"]').value`), 'PENDING');
  await setValue(form + ' [aria-label="Date range"]', 'custom');
  await setValue(form + ' input[type=date]', '2099-12-01');
  await setValue(form + ' label:last-child input[type=date]', '2099-12-31');
  await setValue(form + ' [aria-label="Date type"]', 'sessionStart');
  await setValue(form + ' [aria-label="Booking status"]', 'CONFIRMED');
  await capture?.('02-advanced-filters');
  await clickText('Apply Filters');
  await waitFor(() => observed.lists.at(-1)?.from === '2099-12-01' && observed.lists.at(-1)?.status === 'CONFIRMED', 'Advanced filters were not applied');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Booking summary"] button:nth-child(2)').getAttribute('aria-pressed')`), 'true');
  await click('[aria-label="Remove booking status filter"]');
  await waitFor(() => observed.lists.at(-1)?.from === '2099-12-01' && !observed.lists.at(-1)?.status, 'Status chip did not clear');
  await clickText('Clear All');
  await waitForText('Amaya Perera');
  await click('[aria-label="Next page"]');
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
  await click('tbody tr:first-child');
  await waitForText('reporting@example.invalid');
  await waitForText('Colombo FitPod');
  await capture?.('04-booking-details');
  await assertWidths();
  await clickText('Payment');
  await waitForText('Verified payments');
  await waitForText('Participant payments');
  await clickText('Activity');
  await waitForText('Booking created');
  await waitForText('Payment recorded');
  if (send) {
    const [x, y] = await evaluate(`(() => {
      const rect = document.querySelector('[aria-label="Copy full booking ID"]').getBoundingClientRect();
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await waitForText('Copied');
    await evaluate('void navigator.clipboard.readText().then(id => { window.copiedBookingId = id; })');
    await waitFor(() => evaluate('window.copiedBookingId === ' + JSON.stringify(id)), 'Clipboard did not receive the full booking UUID');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  } else await click('[aria-label="Close booking details"]');
  await waitFor(() => evaluate('!document.querySelector("#booking-details")'), 'Drawer did not close');
  await evaluate('window.scrollTo({ top: 180, behavior: "instant" })');
  await waitFor(() => evaluate('window.scrollY === 180'), 'Table did not scroll to the verification position');
  const scrollBefore = await evaluate('window.scrollY');
  await click('tbody tr:first-child');
  await waitForText('reporting@example.invalid');
  await click('[aria-label="Close booking details"]');
  await waitFor(() => evaluate('!document.querySelector("#booking-details")'), 'Drawer did not close');
  assert.equal(await evaluate('window.scrollY'), scrollBefore);
  await clickText('Agenda View');
  await waitForText('Scheduled fixture cleaning');
  await waitForText('Available slots');
  await capture?.('03-agenda');
  await clickText('Week');
  await waitFor(() => observed.calendars.some(query => query.view === 'week' && query.podId === pod.id), 'Week calendar did not request the selected pod');
  await waitFor(() => evaluate(`Boolean(document.querySelector('[aria-label="Week agenda"]'))`), 'Week calendar did not render');
  const previousWeek = addDays(observed.calendars.at(-1).date, -7);
  await click('[aria-label="Previous week"]');
  await waitFor(() => observed.calendars.at(-1)?.date === previousWeek, 'Previous week did not navigate');
  await clickText('Today');
  await waitFor(() => observed.calendars.at(-1)?.date === startOfWeek(dateKey(Date.now())), 'Today did not reset Agenda date');
  await clickText('List View');
  await waitForText('Amaya Perera');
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

export async function checkUnifiedBookingBrowser({ evaluate, clickText, waitForText, waitFor, assertWidths, capture }, fixture) {
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const active = label => evaluate(`[...document.querySelectorAll('[aria-label="Booking view"] button')]
    .find(button => button.textContent.trim() === ${JSON.stringify(label)})?.getAttribute('aria-pressed') === 'true'`);
  const waitView = label => waitFor(() => active(label), 'View did not activate: ' + label);
  const date = '2099-12-12';
  const setInput = (selector, value, eventName) => evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event(${JSON.stringify(eventName)}, { bubbles: true }));
  })()`);
  await waitForText('Amaya Perera');
  await waitForText('Loading booking summary');
  fixture.releaseSummary();
  await waitForText('Could not load booking summary');
  await clickText('Retry booking summary');
  await waitFor(() => evaluate(`document.querySelector('[aria-label="Booking summary"]')?.textContent.includes('11')`), 'Summary did not load');
  await waitView('List View');
  assert.equal(await evaluate('location.search'), '');
  assert.equal(fixture.observed.calendars.length, 0);
  assert.equal(await evaluate(`document.querySelectorAll('[aria-label="Booking summary"] button').length`), 6);
  assert.equal(await evaluate(`document.querySelectorAll('nav a[href="/admin/availability"]').length`), 0);
  await capture?.('01-list');
  await setInput('input[type=search]', 'Amaya', 'input');
  await waitFor(() => fixture.observed.lists.at(-1)?.q === 'Amaya', 'Search was not sent');

  await clickText('Agenda View');
  await waitView('Agenda View');
  assert.equal(await evaluate('location.search'), '?view=agenda');
  await waitForText('Scheduled fixture cleaning');
  await setInput('input[aria-label="Selected agenda date"]', date, 'change');
  await waitFor(() => fixture.observed.calendars.at(-1)?.date === date, 'Agenda date did not change');
  await waitForText('Scheduled fixture cleaning');
  await capture?.('02-agenda');

  await clickText('Schedule View');
  await waitView('Schedule View');
  assert.equal(await evaluate('location.search'), '?view=schedule');
  await waitForText('Confirmed group booking');
  assert.ok(await evaluate('Boolean(document.querySelector(".week-scroll"))'));
  await setInput('input[aria-label="Selected date"]', date, 'change');
  await waitFor(() => fixture.observed.calendars.at(-1)?.date === startOfWeek(date), 'Schedule week did not change');
  await waitForText('Confirmed group booking');
  await capture?.('03-schedule');
  await assertWidths();

  const calendarRequests = fixture.observed.calendars.length;
  await evaluate('history.back()');
  await waitView('Agenda View');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Selected agenda date"]').value`), date);
  await evaluate('history.back()');
  await waitView('List View');
  assert.equal(await evaluate('document.querySelector("input[type=search]").value'), 'Amaya');
  await evaluate('history.forward()');
  await waitView('Agenda View');
  await evaluate('history.forward()');
  await waitView('Schedule View');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Selected date"]').value`), date);
  assert.equal(fixture.observed.calendars.length, calendarRequests);

  await click('[aria-label="Calendar view"] button:first-child');
  await waitFor(() => evaluate(`document.querySelector('[aria-label="Daily timetable"]')?.getClientRects().length > 0`), 'Schedule Day did not render');
  await click('[aria-label="Calendar view"] button:last-child');
  await waitFor(() => evaluate('document.querySelector(".week-scroll")?.getClientRects().length > 0'), 'Schedule Week did not render');
  await click('.week-block[aria-controls="schedule-booking"]');
  await waitFor(() => evaluate('document.querySelector("#schedule-booking")?.innerText.includes("Ishara Bandara")'),
    'Schedule preview did not load booking details');
  const detailRequests = fixture.observed.details;
  await click('#schedule-booking a');
  await waitFor(() => evaluate('Boolean(document.querySelector("#booking-details[open]"))'), 'Schedule booking did not open full details');
  await waitForText('reporting@example.invalid');
  assert.equal(fixture.observed.details, detailRequests);
  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 1);
  assert.equal(await evaluate('new URLSearchParams(location.search).get("view")'), 'schedule');
  await click('#booking-details [aria-label="Close booking details"]');
  await waitFor(() => evaluate('!document.querySelector("dialog[open]")'), 'Booking details did not close');
  await waitView('Schedule View');

  await click('[aria-label="Booking summary"] button:nth-child(4)');
  await waitView('List View');
  await waitFor(() => fixture.observed.lists.at(-1)?.status === 'PENDING', 'Summary status did not apply in List View');
  assert.equal(await evaluate('document.querySelector("input[type=search]").value'), 'Amaya');
  console.log('Unified Booking Management views verified in Chromium.');
}
