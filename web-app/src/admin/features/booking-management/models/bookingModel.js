import { MINUTE, addDays, dateKey, localTimestamp, timestamp } from './bookingDates.js';
import { paymentStatuses as canonicalPayments, paymentDisplay } from '../../../../shared/models/paymentStatus.js';

export const bookingStatuses = {
  PENDING: { label: 'Pending', tone: 'amber' },
  CONFIRMED: { label: 'Confirmed', tone: 'lime' },
  COMPLETED: { label: 'Completed', tone: 'green' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
  EXPIRED: { label: 'Expired', tone: 'red' },
};

export const paymentStatuses = {
  ...canonicalPayments,
  COMPLETED: canonicalPayments.SUCCESS,
  PARTIAL: paymentDisplay('PARTIAL'),
};

export const bookingTypes = { SOLO: 'Individual', SHARED: 'Group' };
export const paymentMethods = { WALLET: 'FitPod Wallet', PAYHERE: 'PayHere', MIXED: 'Wallet and PayHere' };
export const participantRoles = { ORGANIZER: 'Organizer', MEMBER: 'Member' };
export const invitationStatuses = {
  ACCEPTED: { label: 'Accepted', tone: 'green' },
  PENDING: { label: 'Invited', tone: 'amber' },
  DECLINED: { label: 'Declined', tone: 'red' },
  EXPIRED: { label: 'Expired', tone: 'grey' },
};
export const accessPassStatuses = {
  ACTIVE: { label: 'Active', tone: 'lime' },
  SCHEDULED: { label: 'Scheduled', tone: 'lime' },
  EXPIRED: { label: 'Expired', tone: 'grey' },
  REVOKED: { label: 'Revoked', tone: 'red' },
  NOT_ISSUED: { label: 'Not issued', tone: 'grey' },
};

export function lookup(mapping, value, fallback = 'Unavailable') {
  return typeof value === 'string' && Object.hasOwn(mapping, value) ? mapping[value] : fallback;
}

export function statusDisplay(mapping, value) {
  return lookup(mapping, value, { label: value ? 'Unknown' : 'Unavailable', tone: 'grey' });
}

export const schedulingSettings = {
  openingTime: '04:00',
  closingTime: '23:30',
  durations: [60, 90, 120, 150, 180],
  cleaningMinutes: 15,
  holdMinutes: 5,
};

const moneyFormatter = new Intl.NumberFormat('en-LK', {
  style: 'currency', currency: 'LKR', currencyDisplay: 'code',
});

export const formatMoney = (amount) => Number.isFinite(amount) || (typeof amount === 'string' && /^-?\d+(?:\.\d+)?$/.test(amount))
  ? moneyFormatter.format(amount) : 'Unavailable';

export function participantCollections(participants) {
  const amounts = (participants ?? []).map(({ paidAmount }) => paidAmount).filter(Number.isFinite);
  return {
    total: amounts.length ? amounts.reduce((sum, amount) => sum + Math.round(amount * 100), 0) / 100 : null,
    incomplete: amounts.length < (participants?.length ?? 0),
  };
}

export function bookingSummary(bookings, now) {
  const summary = { total: bookings.length, upcoming: 0, completed: 0, pending: 0, cancelled: 0, expired: 0 };
  for (const booking of bookings) {
    switch (booking.status) {
      case 'CONFIRMED':
        if (booking.paymentStatus === 'COMPLETED' && timestamp(booking.sessionStart) > timestamp(now)) {
          summary.upcoming++;
        }
        break;
      case 'COMPLETED': summary.completed++; break;
      case 'PENDING': summary.pending++; break;
      case 'CANCELLED': summary.cancelled++; break;
      case 'EXPIRED': summary.expired++; break;
    }
  }
  return summary;
}

const customers = [
  { name: 'Nimal Perera', email: 'nimal.perera@example.com' },
  { name: 'Kavindi Silva', email: 'kavindi.silva@example.com' },
  { name: 'Sahan Dias', email: 'sahan.dias@example.com' },
  { name: 'Dinuka Jayasinghe', email: 'dinuka.j@example.com' },
  { name: 'Amara Fernando', email: 'amara.fernando@example.com' },
  { name: 'Tharushi Senanayake', email: 'tharushi.s@example.com' },
];

const iso = (time) => new Date(time).toISOString();

export function createMockSchedule(now) {
  const today = dateKey(now);
  const bookings = [];

  function addBooking({ id, day, startTime, duration, group = false, scenario = 'scheduled' }) {
    const sessionStart = localTimestamp(addDays(today, day), startTime);
    const sessionEnd = sessionStart + duration * MINUTE;
    const customerIndex = id % customers.length;
    const customer = customers[customerIndex];
    const totalAmount = duration * 40;
    const held = scenario === 'hold';
    const expired = scenario === 'expired';
    const cancelled = scenario === 'cancelled';
    const partial = scenario === 'partial';
    const paid = scenario === 'scheduled' || cancelled;
    const holdStart = now - MINUTE;
    const holdEnd = holdStart + schedulingSettings.holdMinutes * MINUTE;
    const createdAt = held ? holdStart : partial ? holdStart - 20_000
      : localTimestamp(addDays(today, Math.min(day - 2, -1)), '08:34:26') + (id % 60) * MINUTE;
    const status = held || partial ? 'PENDING' : expired ? 'EXPIRED' : cancelled ? 'CANCELLED'
      : sessionEnd <= now ? 'COMPLETED' : 'CONFIRMED';
    const paymentStatus = paid ? 'COMPLETED' : partial ? 'PARTIAL' : 'PENDING';
    const reference = `FP-M${id}`;
    const participants = group ? [0, 1, 2].map((index) => {
      const participant = customers[(customerIndex + index) % customers.length];
      const participantPaid = paid || (partial && index === 0);
      return {
        id: `${reference}-P${index + 1}`,
        name: participant.name,
        role: index === 0 ? 'ORGANIZER' : 'MEMBER',
        invitationStatus: held && index === 2 ? 'PENDING' : 'ACCEPTED',
        paymentStatus: participantPaid ? 'COMPLETED' : 'PENDING',
        paidAmount: participantPaid ? totalAmount / 3 : 0,
      };
    }) : null;

    bookings.push({
      id: reference,
      customerName: customer.name,
      customerEmail: customer.email,
      bookingType: group ? 'SHARED' : 'SOLO',
      createdAt: iso(createdAt),
      sessionStart: iso(sessionStart),
      sessionEnd: iso(sessionEnd),
      participantCount: group ? 3 : 1,
      participants,
      totalAmount,
      status,
      paymentStatus,
      paymentOutcomes: paid || partial ? ['SUCCESS'] : held ? ['PENDING'] : [],
      paymentMethod: paid || partial || expired ? (id % 2 ? 'WALLET' : 'PAYHERE') : null,
      paidAt: paid ? iso(createdAt + 32_000) : null,
      holdExpiresAt: held ? iso(holdEnd)
        : partial || expired ? iso(createdAt + schedulingSettings.holdMinutes * MINUTE) : null,
      cancelledAt: cancelled ? iso(createdAt + 65 * MINUTE) : null,
      cancellationReason: cancelled ? 'Customer could no longer attend.' : null,
      accessPass: paid ? {
        status: cancelled ? 'REVOKED' : sessionEnd <= now ? 'EXPIRED' : sessionStart > now ? 'SCHEDULED' : 'ACTIVE',
        validFrom: iso(sessionStart),
        validUntil: iso(sessionEnd),
      } : { status: 'NOT_ISSUED' },
    });
  }

  for (let day = -14; day <= 14; day++) {
    const id = 1040 + day;
    addBooking({ id, day, startTime: '08:00', duration: 90, group: id % 3 === 0 });
    if (day % 2 === 0) addBooking({ id: id + 40, day, startTime: '17:30', duration: 120, group: true });
  }

  addBooking({ id: 1101, day: 0, startTime: '14:00', duration: 60, scenario: 'cancelled' });
  addBooking({ id: 1102, day: 0, startTime: '15:00', duration: 60, scenario: 'expired' });
  const holdDay = now + schedulingSettings.holdMinutes * MINUTE < localTimestamp(today, '20:00') ? 0 : 1;
  addBooking({ id: 1103, day: holdDay, startTime: '20:00', duration: 60, group: true, scenario: 'hold' });
  addBooking({ id: 1104, day: holdDay, startTime: '21:30', duration: 90, group: true, scenario: 'partial' });

  return {
    bookings,
    maintenance: [{
      id: 'mock-maintenance',
      start: iso(localTimestamp(today, '12:00')),
      end: iso(localTimestamp(today, '13:00')),
      label: 'Pod equipment inspection',
    }],
    settings: schedulingSettings,
  };
}

// This data source is the boundary for a future admin API adapter.
export async function loadMockBookingSchedule({ now }) {
  return createMockSchedule(now);
}
