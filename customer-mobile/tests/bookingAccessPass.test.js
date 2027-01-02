const assert = require('node:assert/strict');
const test = require('node:test');
const { assertAccessPassRendered } = require('./helpers/groupBookingApiRender');

const bookingId = 'group-with-one-shared-pass';
const passcode = String(require('node:crypto').randomInt(100000, 1000000));

function detailsFor(overrides = {}) {
  const now = Date.now();
  const starts = new Date(now - 60000).toISOString();
  const ends = new Date(now + 3660000).toISOString();
  return {
    id: bookingId, booking_type: 'SHARED', status: 'CONFIRMED', payment_status: 'COMPLETED',
    is_organizer: false, viewer_payment_status: 'SUCCESS', viewer_share: '500.00',
    start_time: starts, end_time: ends, server_now: new Date(now).toISOString(),
    access_passcode: null, access_passcode_status: 'ACTIVE', passcode_mode: 'DEMO_ONLY',
    passcode_valid_from: starts, passcode_valid_until: ends,
    ...overrides,
  };
}

const clientFor = (details, state = 'ACTIVE') => ({
  async get(url) {
    if (url === '/bookings/'+bookingId+'/access/status' || url === '/bookings/'+bookingId+'/access') {
      return {data:{data:{
        demo:true, provider:'MOCK', bookingId, state, now:Date.now(),
        start:Date.parse(details.passcode_valid_from), end:Date.parse(details.passcode_valid_until),
        credentialAvailable:state==='ACTIVE',
        ...(state==='ACTIVE' && url.endsWith('/access') ? {passcode} : {}),
      }}};
    }
    if (url === `/group-bookings/${bookingId}` && details.booking_type === 'SHARED') {
      return { data: { data: {
        ...details,
        organizer_name: 'Organizer',
        viewer: { customerId: 'viewer', splitAmount: details.viewer_share },
        workflow: { protocol_version: 2, round_number: 2 },
        participants: [{ customer_id: 'viewer', invitation_id: 'invitation', name: 'Viewer', status: 'PAID' }],
      } } };
    }
    assert.equal(url, `/bookings/${bookingId}`);
    return { data: { data: details } };
  },
});

test('the organizer and paid participant each see exactly one upper Access Pass alongside group information', async () => {
  for (const isOrganizer of [false, true]) {
    await assertAccessPassRendered(clientFor(detailsFor({ is_organizer: isOrganizer })), bookingId, passcode);
  }
});

test('an authorized participant retains the inline pass when the response omits the booking type', async () => {
  const details = detailsFor();
  delete details.booking_type;
  await assertAccessPassRendered(clientFor(details), bookingId, passcode);
});

test('an unpaid or ineligible participant cannot reveal the inline pass', async () => {
  for (const [overrides,status] of [
    [{ viewer_payment_status: null, access_passcode: null, access_passcode_status: null },'ACCESS_DENIED'],
    [{ status: 'PENDING', payment_status: 'PENDING' },'PAYMENT_PENDING'],
    [{ status: 'CANCELLED' },'CANCELLED'],
    [{ access_passcode_status:'EXPIRED' },'EXPIRED'],
    [{},'PREPARING'], [{},'REVOKED'],
  ]) {
    await assertAccessPassRendered(clientFor(detailsFor(overrides),status), bookingId, null, {status});
  }
});

test('Individual Booking retains exactly one Access Pass card above the booking information', async () => {
  const details = detailsFor({ booking_type: 'SOLO', is_organizer: true });
  await assertAccessPassRendered(clientFor(details), bookingId, passcode);
});

test('future pass cannot be revealed', async () => {
  await assertAccessPassRendered(clientFor(detailsFor({ passcode_valid_from: new Date(Date.now()+60000).toISOString() }), 'NOT_YET'), bookingId, null, {status:'NOT_YET'});
});
