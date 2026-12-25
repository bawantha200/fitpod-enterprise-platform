import assert from 'node:assert/strict';
import { addDays, dateKey, startOfWeek } from '../../src/admin/features/booking-management/models/bookingDates.js';

const pod = { id: 'a0000000-0000-4000-8000-000000000001', name: 'Fixture Pod', status: 'AVAILABLE' };
const id = 'b0000000-0000-4000-8000-000000000001';
const date = '2099-12-12';
const historicalDate = addDays(date, 1);
const monday = startOfWeek(date);
const startTime = date + 'T09:00:00+05:30';
const endTime = date + 'T10:15:00+05:30';
const event = { id, bookingType: 'SHARED', status: 'CONFIRMED', customerName: 'Fixture Organizer',
  sessionStart: startTime, sessionEnd: endTime, occupiedUntil: date + 'T10:35:00+05:30',
  cleaningBufferMinutes: 20, paymentStatus: 'COMPLETED' };
const individual = { ...event, id: 'c0000000-0000-4000-8000-000000000001', bookingType: 'SOLO',
  sessionStart: date + 'T11:00:00+05:30', sessionEnd: date + 'T11:30:00+05:30' };
const periods = [
  ['closed', '00:00', '08:00'],
  ['cleaning', '08:00', '08:15'],
  ['hold', '08:30', '09:00'],
  ['group', '09:00', '10:15', id],
  ['buffer', '10:15', '10:35'],
  ['individual', '11:00', '11:30', individual.id],
  ['blocked', '11:30', '12:00'],
].map(([kind, start, end, bookingId]) => ({
  kind, startTime: date + 'T' + start + ':00+05:30', endTime: date + 'T' + end + ':00+05:30', bookingId,
}));

const sampleWeek = [
  [['closed', '00:00', '08:00'], ['available', '08:00', '11:30'], ['cleaning', '11:30', '12:00'], ['available', '12:00', '15:00']],
  [['closed', '08:00', '12:30'], ['available', '12:30', '16:45']],
  [['available', '08:00', '09:45'], ['blocked', '09:45', '11:15'], ['available', '11:15', '15:00']],
  [['past', '08:00', '12:00'], ['available', '12:00', '16:00']],
  [['available', '08:00', '10:00'], ['unavailable', '10:00', '10:30'], ['cleaning', '10:30', '11:15'], ['available', '11:15', '14:00']],
  [],
  [],
];

const history = [
  { ...individual, id: 'c0000000-0000-4000-8000-000000000002', status: 'COMPLETED', sessionStart: historicalDate + 'T09:00:00+05:30',
    sessionEnd: historicalDate + 'T10:15:00+05:30' },
  { ...event, id: 'c0000000-0000-4000-8000-000000000003', status: 'CANCELLED', sessionStart: historicalDate + 'T10:30:00+05:30',
    sessionEnd: historicalDate + 'T11:15:00+05:30', blocksAvailability: false },
];

export function createAvailabilityFixture() {
  const gate = Promise.withResolvers();
  const dates = [];
  const views = [];
  return {
    dates, views, release: gate.resolve,
    async response(url, authorized) {
      if (url.pathname === '/api/pods') return [200, [pod]];
      if (!url.pathname.startsWith('/api/admin/bookings')) return null;
      if (!authorized) return [401, null];
      if (url.pathname.endsWith('/calendar')) {
        const selected = url.searchParams.get('date');
        const view = url.searchParams.get('view');
        dates.push(selected);
        views.push(view);
        if (dates.length === 1) {
          await gate.promise;
          return [503, null];
        }
        const day = { date, events: [event, individual], availableSlots: [], operatingHours: [], cleaningWindows: [],
          changeoverBuffers: [], unavailableIntervals: [], timetable: {
            confirmedCount: 2, activeHoldCount: 1, availableMinutes: 0, scheduledCleaningMinutes: 15,
            configuredBufferMinutes: 10, periods,
          } };
        const historical = { ...day, date: historicalDate, events: history, timetable: {
          ...day.timetable, confirmedCount: 0, activeHoldCount: 0, availableMinutes: null,
          scheduledCleaningMinutes: null, configuredBufferMinutes: null,
          periods: [
            { kind: 'unknown', startTime: historicalDate + 'T00:00:00+05:30', endTime: addDays(historicalDate, 1) + 'T00:00:00+05:30' },
            ...history.map(record => ({ kind: record.status.toLowerCase(), startTime: record.sessionStart,
              endTime: record.sessionEnd, bookingId: record.id })),
          ],
        } };
        const days = view === 'week' ? Array.from({ length: 7 }, (_, index) => {
          const column = addDays(startOfWeek(selected), index);
          if (column === date) return day;
          if (column === historicalDate) return historical;
          const neighboringPeriods = startOfWeek(selected) === monday ? sampleWeek[index].map(([kind, start, end]) => ({
            kind, startTime: column + 'T' + start + ':00+05:30', endTime: column + 'T' + end + ':00+05:30',
          })) : [];
          return { ...day, date: column, events: [], timetable: { ...day.timetable, periods: neighboringPeriods } };
        }) : selected === date ? [day] : selected === historicalDate ? [historical] : [];
        return [200, { pod, asOf: startTime.replace(':00+05:30', ':00.456+05:30'), days }];
      }
      if (url.pathname.endsWith(id)) return [200, {
        ...event, customer: { name: 'Fixture Organizer', email: 'private@example.invalid' },
        totalAmount: '3250.00', participants: [{ id: 'member', name: 'Fixture Member' }],
      }];
      if (url.pathname.endsWith('/summary')) return [200, {}];
      return [200, { items: [], filteredTotal: 0, page: 1, pageSize: 10 }];
    },
  };
}

export async function checkAvailability({ navigate, waitForText, submit, clickText, evaluate, waitFor, assertWidths, capture }, fixture) {
  const clickByLabel = label => evaluate('document.querySelector(' + JSON.stringify('[aria-label="' + label + '"]') + ').click()');
  const pickDate = (value = date) => evaluate(`(() => {
    const input = document.querySelector('input[type=date]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const initial = dateKey(Date.now());
  await navigate('/admin/availability?' + new URLSearchParams({ date: initial, podId: pod.id }));
  await waitForText('Sign In to Admin Portal');
  await submit();
  await waitForText('Loading schedule');
  assert.deepEqual(await evaluate(`[location.pathname, ...['view', 'date', 'podId'].map(key => new URLSearchParams(location.search).get(key))]`),
    ['/admin/bookings', 'schedule', initial, pod.id]);
  fixture.release();
  await waitForText('Could not load schedule');
  await clickText('Retry schedule');
  await waitFor(() => evaluate('document.querySelectorAll(".week-day-button").length === 7'), 'Default week grid missing');
  assert.equal(fixture.views[0], 'week');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".week-day-button")].map(day => day.textContent.slice(0, 3))'),
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(fixture.dates[0], startOfWeek(dateKey(Date.now())));
  assert.equal(await evaluate('document.querySelectorAll(".week-day-button[aria-current=date]").length'), 1);
  assert.ok(await evaluate('Boolean(document.querySelector(".week-now"))'));
  assert.ok(await evaluate(`(() => {
    const viewport = document.querySelector('.week-scroll').getBoundingClientRect();
    const indicator = document.querySelector('.week-now').getBoundingClientRect();
    return indicator.top >= viewport.top && indicator.top <= viewport.bottom;
  })()`));
  assert.ok(await evaluate(`(() => {
    const calendar = document.querySelector('.week-scroll');
    const sidebar = document.querySelector('.admin-sidebar-nav');
    const scrollbar = getComputedStyle(calendar, '::-webkit-scrollbar');
    const thumb = '::-webkit-scrollbar-thumb';
    return scrollbar.width === getComputedStyle(sidebar, '::-webkit-scrollbar').width &&
      scrollbar.height === scrollbar.width &&
      getComputedStyle(calendar, thumb).backgroundColor === getComputedStyle(sidebar, thumb).backgroundColor;
  })()`));
  await evaluate('document.querySelector("input[type=date]").showPicker = () => { window.pickerOpened = true; }; true');
  await clickByLabel('Choose date');
  assert.ok(await evaluate('window.pickerOpened'));

  await pickDate();
  await waitForText('Confirmed group booking');
  await waitForText('Historical schedule');
  await waitForText('Completed booking');
  await waitForText('Cancelled booking');
  assert.equal(await evaluate('document.querySelector(".week-block[data-kind=unknown]").textContent'), '');
  assert.match(await evaluate('document.querySelector(".week-block[data-kind=unknown]").title'), /predates the booking configuration baseline/);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".week-block[data-kind=cancelled]")).borderTopStyle'), 'dashed');
  assert.equal(fixture.dates.at(-1), monday);
  const blockHeight = label => evaluate(`[...document.querySelectorAll(".week-column")[5].querySelectorAll(".week-block")].find(
    block => block.title.startsWith(${JSON.stringify(label)})).offsetHeight`);
  assert.equal(await blockHeight('Confirmed group booking'), 80);
  assert.equal(await blockHeight('Confirmed individual booking'), 32);
  assert.equal(await blockHeight('Scheduled cleaning'), 16);
  assert.equal(await blockHeight('Active reservation hold'), 32);
  assert.equal(await blockHeight('Booking cleaning buffer'), 21);
  assert.equal(await blockHeight('Blocked'), 32);
  assert.equal(await blockHeight('Closed'), 512);
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".week-heading")).position'), 'sticky');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".week-axis")).position'), 'sticky');
  await waitForText('Last updated');
  assert.match(await evaluate('[...document.querySelectorAll("p")].find(p => p.textContent.includes("Last updated")).textContent'), /09:00:00\s*$/);
  if (capture) await capture();
  await assertWidths();
  await evaluate('document.querySelector("[aria-controls=schedule-booking]").click()');
  await waitForText('Fixture Member');
  await waitForText('Occupied until');
  assert.equal(await evaluate('document.querySelector("dialog").innerText.includes("private@example.invalid")'), false);
  await assertWidths();
  await clickByLabel('Close booking details');

  await clickByLabel('Next week');
  await waitFor(() => fixture.dates.at(-1) === addDays(monday, 7), 'Next week request missing');
  await clickByLabel('Previous week');
  await waitForText('Confirmed group booking');
  const requested = fixture.dates.length;
  const scrollPosition = await evaluate(`(() => {
    const grid = document.querySelector('.week-scroll');
    grid.scrollTop = 410;
    grid.scrollLeft = 30;
    return [grid.scrollTop, grid.scrollLeft];
  })()`);
  await clickText('Refresh');
  await waitFor(() => fixture.dates.length === requested + 1 && fixture.dates.at(-1) === monday, 'Refresh request missing');
  await waitFor(() => evaluate('[...document.querySelectorAll("button")].some(button => button.textContent.trim() === "Refresh" && !button.disabled)'), 'Refresh did not finish');
  assert.deepEqual(await evaluate('[document.querySelector(".week-scroll").scrollTop, document.querySelector(".week-scroll").scrollLeft]'), scrollPosition);
  await pickDate(monday);
  await waitFor(() => evaluate('document.querySelector("input[type=date]").value === ' + JSON.stringify(monday)), 'Same-week date selection missing');
  assert.equal(fixture.dates.length, requested + 1);
  assert.ok(await evaluate('Boolean(document.querySelector(".week-block--event"))'));
  await clickText('Today');
  await waitFor(() => evaluate('document.querySelector("input[type=date]").value === ' + JSON.stringify(dateKey(Date.now()))),
    'Today did not select the current date');
  await pickDate();
  await waitForText('Confirmed group booking');
  await evaluate('document.querySelector(".week-day-button.text-adm-lime").click()');
  await waitFor(() => fixture.views.at(-1) === 'day' && fixture.dates.at(-1) === date, 'Day heading did not open its date');
  await waitForText('Confirmed group booking');
  await clickByLabel('Next day');
  await waitForText('Historical schedule');
  await waitForText('Cancelled booking');
  assert.ok(await evaluate(`Boolean(document.querySelector('[aria-label="Daily timetable"]'))`));
  await clickByLabel('Previous day');
  await waitForText('Confirmed group booking');
  await clickText('Week');
  await waitForText('Confirmed group booking');
  await evaluate('document.querySelector("[aria-controls=schedule-booking]").click()');
  await evaluate('document.querySelector("dialog a").click()');
  await waitFor(() => evaluate('document.querySelector("#booking-details")?.innerText.includes("Fixture Member")'), 'Booking Management did not open the linked booking');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("view")'), 'schedule');
  assert.equal(await evaluate('document.querySelectorAll("dialog[open]").length'), 1);
}
