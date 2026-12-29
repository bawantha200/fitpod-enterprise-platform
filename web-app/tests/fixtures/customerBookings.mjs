import { sessionMarker } from './customerSession.mjs';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const iso = mins => new Date(Date.parse('2026-12-20T03:00Z') + mins * 60000).toISOString();
const rows = ['CONFIRMED','PENDING','COMPLETED','CANCELLED','EXPIRED'].map((status, i) => ({
  id: 'a50cd28' + i + '-3430-4652-bbaa-a02eb8cf4c36',
  pod_name: 'FitPod ' + (i % 2 ? '02' : '01'), pod_location: 'Colombo',
  status, is_organizer: true, booking_type: i === 2 ? 'SHARED' : 'SOLO',
  viewer_share: i === 2 ? '1000.00' : null, total_amount: i === 2 ? '4000.00' : '2500.00',
  start_time: iso(2160 - 1440*i), end_time: iso(2250 - 1440*i), created_at: iso(-15 - 1440*i),
  payment_status: [0,2].includes(i) ? 'COMPLETED' : 'PENDING', server_now: iso(0), hold_expires_at: iso(8),
}));
const credit = { amount: '2500.00', currency: 'LKR', destination: 'FITPOD_WALLET' };
const preview = { expected_refund: credit, server_now: iso(0), deadline: iso(45), refund_processing: 'WALLET_CREDIT_ON_CONFIRM' };
let mode = 'normal';
let receipt;
export async function bookingFixture(req, res, path) {
  const send = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: status === 200, data }));
  };
  if (req.headers.authorization !== 'Bearer ' + sessionMarker) return send(401);
  if (path === '/api/group-bookings/invitations') return send(200, []);
  if (path === '/api/group-bookings/' + rows[2].id) {
    return send(200, { ...rows[2], organizer_name: 'Test organizer', viewer: { splitAmount: '1000.00' } });
  }
  if (path === '/api/bookings/my') {
    if (mode === 'slow') await delay(1200);
    if (mode === 'error') return send(503);
    return send(200, { bookings: mode === 'empty' ? [] : rows });
  }
  const row = rows.find(b => b.id === path.split('/')[3]);
  if (!row) return send(404);
  if (req.method === 'GET') return send(200, { ...row,
    ...(row === rows[0] && !receipt ? { paid_cancellation: preview, access_passcode: '123456',
      access_passcode_status: 'ACTIVE', passcode_mode: 'DEMO_ONLY', passcode_valid_until: row.end_time,
      payment_method: 'WALLET', payment_date: iso(-15), transaction_id: 'fixture-payment' } : {}),
    paid_refund: row === rows[0] ? receipt : null });
  if (path.endsWith('/cancel-paid') && row === rows[0]) {
    if (mode === 'conflict') return send(409);
    receipt = { ...credit, id: 'fixture-refund', credited_at: iso(1) };
    row.status = 'CANCELLED';
    return send(200, { booking_id: row.id, status: row.status, payment_status: row.payment_status, refund: receipt, refund_processing: 'CREDITED' });
  }
  if (path.endsWith('/cancel') && row === rows[1]) {
    row.status = 'CANCELLED';
    return send(200, { cancelled: true });
  }
  return send(409);
}

export async function checkCustomerBookings({ send, evaluate, waitFor, waitForText, navigate, calls }) {
  const widths = [320,360,390,430,768,1024,1440];
  const route = '/customer/bookings';
  const details = route + '/' + rows[0].id;
  const listCalls = () => calls.filter(c => c.path === '/api/bookings/my').length;
  const detailCalls = () => calls.filter(c => c.path === '/api/bookings/' + rows[0].id).length;
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  const resize = width => send('Emulation.setDeviceMetricsOverride', { width, height: width < 768 ? 844 : 1000, deviceScaleFactor: 1, mobile: width < 768 });
  const capture = async name => {
    if (!process.env.FITPOD_BOOKING_EVIDENCE) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(process.env.FITPOD_BOOKING_EVIDENCE, name + '.png'), Buffer.from(data, 'base64'));
  };
  await waitFor(() => evaluate('Boolean(document.querySelector("a[href*=a50cd280]"))'), 'Missing Home booking shortcut');
  const before = listCalls();
  await click('nav a[href="/customer/bookings"]');
  await waitForText('5 matching bookings');
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source:
    `new MutationObserver((_, observer) => {
      const shell = document.querySelector('.customer-shell');
      if (shell) { window.firstShell = shell.className; observer.disconnect(); }
    }).observe(document, { childList: true, subtree: true });` });
  assert.equal(listCalls(), before + 1);
  for (const width of widths) {
    await resize(width);
    await delay(150);
    assert.equal(await evaluate('innerWidth'), width);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'));
    await capture('list-' + width);
  }
  await click('.bk-filters > button:nth-child(2)');
  await click('.bk-choice:nth-of-type(2)');
  await waitForText('1 matching booking');
  await click('.bk-filters .lime:last-child');
  await waitForText('5 matching bookings');
  await click('.bk-card');
  await waitForText('FITPOD / DIGITAL PASS');
  assert.equal(await evaluate('location.pathname'), details);
  assert.ok(!await evaluate('document.body.innerText.includes("123456")'));
  for (const width of [...widths].reverse()) {
    await resize(width);
    await delay(180);
    assert.equal(await evaluate('innerWidth'), width);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'));
    assert.equal(await evaluate('Boolean(document.querySelector(".bk-drawer[open]"))'), width >= 768);
    assert.equal(await evaluate('document.querySelector(".bk-details").scrollWidth <= document.querySelector(".bk-details").clientWidth'), true);
    await capture('detail-' + width);
  }
  assert.equal(listCalls(), before + 1);
  assert.equal(detailCalls(), 1);
  await evaluate('history.back()');
  await waitForText('5 matching bookings');
  await resize(390);
  await waitFor(() => evaluate('Boolean(document.querySelector(".bk-head"))'), 'Missing bookings header');
  await click('.bk-filters > button:nth-child(2)');
  await capture('filters');
  await click('.bk-popup .bk-modes button');
  await click('.bk-card[href*="a50cd282"]');
  await waitForText('View group booking');
  await click('.bk-details button[aria-expanded]');
  await waitForText('Test organizer');
  assert.equal(await evaluate('document.querySelector(".bk-danger")'), null);
  await evaluate('document.querySelector(".bk-details button[aria-expanded]").scrollIntoView({behavior:"instant", block:"center"})');
  await capture('group');
  await click('.bk-head button');
  await waitForText('5 matching bookings');
  await navigate(details);
  await waitForText('FITPOD / DIGITAL PASS');
  assert.match(await evaluate('window.firstShell'), /cp-phone/);
  await send('Page.reload', { ignoreCache: true });
  await waitFor(() => detailCalls() >= 3, 'Mobile hard refresh did not request fresh detail');
  await waitForText('FITPOD / DIGITAL PASS');
  assert.match(await evaluate('window.firstShell'), /cp-phone/);
  await click('.bk-reveal button');
  assert.equal(await evaluate('document.querySelector(".bk-digits").textContent'), '123456');
  await click('.bk-danger');
  await waitForText('Expected refund');
  await capture('confirmation');
  await click('.bk-popup .bk-keep');
  mode = 'conflict';
  await click('.bk-danger');
  await click('.bk-danger.solid');
  await waitForText('Cancellation could not be verified');
  await waitForText('Cancel Booking');
  mode = 'normal';
  await click('.bk-danger');
  await click('.bk-danger.solid');
  await waitForText('Refund completed');
  assert.equal(await evaluate('document.querySelector(".bk-reveal")'), null);
  await evaluate('document.querySelector(".bk-keep").scrollIntoView({behavior:"instant", block:"center"})');
  await capture('refund');
  await navigate(route + '/' + rows[1].id);
  await waitForText('Cancel Booking');
  await click('.bk-danger');
  await waitForText('unpaid hold');
  await click('.bk-danger.solid');
  await waitForText('Booking cancelled.');
  assert.equal(calls.filter(c => c.path.endsWith('/cancel-paid')).length, 2);
  await navigate(route + '/aaaaaaaa-bbbb-cccc-dddd-aaaaaaaaaaaa');
  await waitForText('This booking could not be found');
  assert.equal(await evaluate('document.querySelector(".bk-danger")'), null);
  await resize(1440);
  mode = 'slow';
  await navigate(route);
  await waitForText('Loading bookings');
  assert.match(await evaluate('window.firstShell'), /cp-wide/);
  const loadingY = await evaluate('document.querySelector(".bk-skeleton").getBoundingClientRect().top');
  await capture('loading');
  await waitForText('5 matching bookings');
  assert.equal(await evaluate('document.querySelector(".bk-card").getBoundingClientRect().top'), loadingY);
  for (const [kind, text] of [['empty','No bookings yet'],['error','Could not load your bookings']]) {
    mode = kind;
    await click('.bk-heading button');
    await waitForText(text);
    await capture(kind);
  }
  mode = 'normal';
  await click('.bk-empty button');
  await waitForText('5 matching bookings');
  for (const width of widths) {
    await resize(width);
    const previous = listCalls();
    await send('Page.reload', { ignoreCache: true });
    await waitFor(() => listCalls() > previous, 'Expected cold list request');
    await waitForText('5 matching bookings');
    assert.match(await evaluate('window.firstShell'), width < 768 ? /cp-phone/ : /cp-wide/);
    assert.equal(listCalls(), previous + 1);
  }
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  const saved = await evaluate('localStorage.getItem("fitpod_user")');
  await evaluate('localStorage.removeItem("fitpod_user")');
  const count = detailCalls();
  await navigate(details);
  await waitForText('Sign in to access your customer portal');
  assert.equal(await evaluate('new URLSearchParams(location.search).get("next")'), details);
  assert.equal(detailCalls(), count);
  await evaluate('localStorage.setItem("fitpod_user",' + JSON.stringify(saved) + ')');
}
