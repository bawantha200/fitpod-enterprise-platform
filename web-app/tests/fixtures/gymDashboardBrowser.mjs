import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addDays } from '../../src/admin/features/booking-management/models/bookingDates.js';

const analyticsPath = '/api/admin/bookings/dashboard';
const podId = '56381df0-721f-48e5-bfa4-d779f09469c7';
const bookingId = '532577da-317b-4e32-a0b8-ad70ea8056cd';

export function gymDashboardFixture() {
  const fixture = { empty: false, fail: false, delay: 0, recentStatus: null };
  const pod = { id: podId, name: 'FitPod Central', status: 'AVAILABLE', capacity: 4 };
  fixture.respond = (url, res, authorized) => {
    const { pathname: path, searchParams } = url;
    if (!authorized || ![analyticsPath, analyticsPath + '/recent', '/api/admin/bookings/calendar', '/api/admin/pods'].includes(path)) return false;
    const asOf = new Date().toISOString();
    let data;
    const empty = fixture.empty;
    if (path === analyticsPath) {
      const from = searchParams.get('from');
      const to = searchParams.get('to');
      const length = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
      const previousFrom = addDays(from, -length);
      data = { from, to, previousFrom, previousTo: addDays(from, -1), asOf, statuses: empty ? {} : { COMPLETED: 1, CONFIRMED: 2 },
        series: Array.from({ length }, (_, i) => ({
          day: addDays(from, i), previousDay: addDays(previousFrom, i), current: empty || i ? 0 : 3,
          previous: empty || i ? 0 : 1, completed: empty || i ? 0 : 1, previousCompleted: 0,
        })),
      };
    } else if (path.endsWith('/recent')) {
      fixture.recentStatus = searchParams.get('status');
      data = empty || fixture.recentStatus && fixture.recentStatus !== 'CONFIRMED' ? [] : [{
        id: bookingId, customerName: 'Fixture Customer With An Extended Display Name', podName: pod.name,
        sessionStart: `${searchParams.get('to')}T15:00:00+05:30`, status: 'CONFIRMED',
      }];
    } else if (path.endsWith('/calendar')) {
      const date = searchParams.get('date');
      const times = (start, end) => ({ startTime: `${date}T${start}:00+05:30`, endTime: `${date}T${end}:00+05:30` });
      data = { asOf, pod, days: [{ date, operatingHours: [{ openTime: '07:00', closeTime: '22:00' }],
        events: [], timetable: { availableMinutes: 240, confirmedCount: 1, periods: [
          { kind: 'available', ...times('07:00', '11:00') }, { kind: 'individual', ...times('12:00', '13:00') },
          { kind: 'cleaning', ...times('13:00', '14:00') }, { kind: 'hold', ...times('15:00', '16:00') },
        ] },
      }] };
    } else {
      data = [pod, { ...pod, id: bookingId, name: 'FitPod Annex', status: 'MAINTENANCE' }];
    }
    const status = path === analyticsPath && fixture.fail ? 503 : 200;
    const finish = () => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ success: status === 200, data })); };
    if (path === analyticsPath && fixture.delay) setTimeout(finish, fixture.delay);
    else finish();
    return true;
  };
  return fixture;
}

export async function checkGymDashboard({ send, evaluate, waitFor, temp, calls, restricted, limited, gym, integrated }) {
  const visible = text => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const expectText = text => waitFor(() => visible(text), 'Missing dashboard content: ' + text);
  const buttons = label => evaluate(`Array.from(document.querySelectorAll('.gym-dashboard button')).find(button => button.textContent.trim().toLowerCase() === ${JSON.stringify(label.toLowerCase())})?.click()`);
  const select = (index, value) => evaluate(`(() => {
    const select = document.querySelectorAll('.gym-dashboard select')[${index}];
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const width = value => send('Emulation.setDeviceMetricsOverride', { width: value, height: 1050, deviceScaleFactor: 1, mobile: false });
  const theme = value => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  const root = await mkdtemp(join(temp, 'fitpod-gym-dashboard-'));
  const screenshot = async (name, full = true) => {
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
    const { data } = await send('Page.captureScreenshot', { format: 'png', ...(full ? { clip, captureBeyondViewport: true } : {}) });
    await writeFile(join(root, name + '.png'), Buffer.from(data, 'base64'));
  };
  await theme('dark');
  const started = performance.now();
  if (limited) {
    await expectText('Gym operations');
    assert.equal(await visible('Total Bookings'), false);
    assert.equal(calls.filter(call => [analyticsPath, analyticsPath + '/recent', '/api/admin/pods'].includes(call.path)).length, 0);
    console.log('Default System Admin remained on the Operations Dashboard and issued no Gym Dashboard reads.');
    return;
  }
  if (integrated) {
    await expectText('Booking data as of');
    await select(0, 'custom');
    await evaluate(`(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      for (const field of document.querySelectorAll('.gym-dashboard input[type="date"]')) {
        set.call(field, '2026-12-12');
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    await expectText("Organizer O'Brien%_ fixture");
    assert.equal(await evaluate("document.querySelector('.gym-metric p').textContent"), '2');
    assert.equal(await evaluate("document.querySelectorAll('.gym-dashboard tbody tr').length"), 2);
    assert.ok(await evaluate("document.querySelector('.gym-dashboard a[href*=\"bookingId=b0000000-0000-4000-8000-000000000007\"]') !== null"));
    console.log('Browser rendered real Admin reporting responses from the disposable PostgreSQL fixture.');
    return;
  }
  await expectText('Fixture Customer With An Extended Display Name');
  await expectText('FitPod Annex');
  console.log(`Dashboard fixture readiness wait: ${Math.round(performance.now() - started)} ms (${restricted ? 'System Admin' : 'Super Admin'})`);
  assert.equal(await visible('Booking Revenue'), !restricted);
  assert.equal(calls.filter(call => call.path === analyticsPath).length, 1);
  assert.equal(calls.filter(call => call.path === '/api/admin/bookings/calendar').length, 1);
  assert.ok(await evaluate("!JSON.stringify({ ...localStorage, ...sessionStorage }).includes('Fixture Customer')"));
  assert.ok(await evaluate("document.querySelector('.gym-bar-pair').getAttribute('aria-label').includes('3 bookings')"));
  if (restricted) return;

  for (const size of [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await width(size);
    assert.ok(await evaluate(`innerWidth === ${size} && document.documentElement.scrollWidth <= innerWidth
      && document.querySelector('.gym-dashboard').getBoundingClientRect().right <= innerWidth`), 'Dashboard overflow at ' + size);
    if (size === 390 || size === 768 || size === 1440) await screenshot({ 390: 'mobile-dark', 768: 'tablet-dark', 1440: 'desktop-expanded-dark' }[size]);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 720, height: 525, deviceScaleFactor: 2, mobile: false });
  assert.ok(await evaluate('innerWidth === 720 && document.documentElement.scrollWidth <= innerWidth'),
    'Horizontal overflow at the 200% zoom-equivalent layout width');
  await width(1440);
  await theme('light');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.gym-panel')).backgroundColor"), 'rgb(255, 255, 255)');
  await screenshot('desktop-expanded-light');
  await evaluate("document.querySelector('[aria-label=\"Collapse admin sidebar\"]').click()");
  await waitFor(() => evaluate("Boolean(document.querySelector('[aria-label=\"Expand admin sidebar\"]'))"), 'Sidebar did not collapse');
  await screenshot('desktop-collapsed-light');
  await theme('dark');
  await screenshot('desktop-collapsed-dark');
  await evaluate("document.querySelector('.gym-bar-pair').focus()");
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  assert.ok(await evaluate("document.activeElement.matches('.gym-bar-pair:focus-visible')"));
  await buttons('Revenue');
  await expectText('Net gym booking revenue is unavailable');
  await buttons('Bookings');
  await select(2, 'CANCELLED');
  await expectText('No bookings match this status.');
  assert.equal(gym.recentStatus, 'CANCELLED');
  await select(0, 'custom');
  await expectText('Choose both dates in order');
  assert.ok(await evaluate("Array.from(document.querySelectorAll('.gym-dashboard button')).find(b => b.textContent === 'Refresh').disabled"));
  gym.delay = 200;
  await select(0, '7');
  await expectText('Loading booking metrics');
  await expectText('Booking data as of');
  gym.fail = true;
  await buttons('Refresh');
  await expectText('Showing an earlier snapshot. Refresh failed.');
  await expectText('Booking data as of');
  gym.fail = false;
  gym.empty = true;
  await buttons('Retry');
  await expectText('No bookings in either period.');
  assert.ok(await evaluate("Boolean(document.querySelector('.gym-dashboard a[href=\"/admin/bookings?view=schedule\"]'))"));
  await width(390);
  await evaluate("document.querySelector('[aria-label=\"Open admin navigation\"]').click()");
  await waitFor(() => evaluate("Boolean(document.querySelector('dialog[open] [aria-label=\"Close admin navigation\"]'))"), 'Mobile drawer did not open');
  await screenshot('mobile-drawer-dark', false);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitFor(() => evaluate("!document.querySelector('dialog[open]')"), 'Mobile drawer did not close with Escape');
  await evaluate("document.querySelector('.gym-dashboard a[href=\"/admin/bookings?view=schedule\"]').click()");
  await waitFor(() => evaluate("location.pathname === '/admin/bookings' && location.search === '?view=schedule'"), 'Booking Management link did not navigate');
  console.log('Nine viewport widths, both themes, sidebar states, controls, loading, stale data, empty state and retry verified. Screenshots: ' + root);
}
