import { useState } from 'react';
import { Activity, CalendarDays, Copy, CreditCard, X } from 'lucide-react';
import { formatDate, formatSessionTimes, formatTimestamp, timestamp } from '../../models/bookingDates.js';
import {
  accessPassStatuses, bookingStatuses, bookingTypes, formatMoney, invitationStatuses, lookup,
  participantRoles, paymentMethods, paymentStatuses, statusDisplay,
} from '../../models/bookingModel.js';
import AdminDialog from '../../../../../shared/components/Dialog';
import BookingNotice from './BookingNotice';
import StatusPill from '../../../../components/StatusPill';
import './bookingDetails.css';

function BookingStatus({ mapping, value }) {
  const { label, tone } = statusDisplay(mapping, value);
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

const participationStates = {
  ...invitationStatuses,
  PAID: { label: 'Paid', tone: 'lime' },
  REMOVED: { label: 'Removed', tone: 'grey' },
  REJECTED: { label: 'Rejected', tone: 'red' },
};
const refundDestinations = { FITPOD_WALLET: 'FitPod Wallet' };

function regularLabel(value) {
  return typeof value === 'string' && value ? value.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase()) : null;
}

function Fields({ items }) {
  return <dl className="grid grid-cols-2 gap-2">
    {items.map(([label, value]) => <div className="min-w-0 rounded-lg bg-adm-chip/65 px-3 py-2" key={label}>
      <dt className="mb-1 text-xs text-adm-muted">{label}</dt>
      <dd className="break-words text-sm">{value === '' || value == null ? 'Unavailable' : value}</dd>
    </div>)}
  </dl>;
}

function ParticipantDetails({ participants, payment }) {
  if (!participants?.length) return <p className="text-sm text-adm-muted">Participant details are unavailable.</p>;
  return <ul className="space-y-2">
    {participants.map(person => <li key={person.id} className="rounded-lg border border-adm-line p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <strong>{person.name || 'Unavailable'}</strong>
        {payment ? <BookingStatus mapping={paymentStatuses} value={person.paymentStatus} />
          : <BookingStatus mapping={participationStates} value={person.participationStatus} />}
      </div>
      {payment ? <Fields items={[
        ['Agreed amount', formatMoney(person.agreedAmount)], ['Collected', formatMoney(person.collectedAmount)],
        ['Refunded', formatMoney(person.refundedAmount)],
      ]} /> : <p className="text-xs text-adm-muted">
        {[lookup(participantRoles, person.role), regularLabel(person.removedReason)].filter(Boolean).join(' · ')}
      </p>}
    </li>)}
  </ul>;
}

function Overview({ booking }) {
  const pass = booking.accessPass;
  const workflow = booking.groupWorkflow;
  const group = booking.bookingType === 'SHARED';
  const expiry = booking.holdExpiresAt;
  const buffer = booking.cleaningBufferMinutes;
  const released = ['CANCELLED', 'EXPIRED'].includes(booking.status);
  const fields = [
    ['Booking reference', booking.id],
    [group ? 'Organizer' : 'Customer', booking.customer?.name],
    ['Email', booking.customer?.email],
    ['Booked On', formatTimestamp(booking.createdAt, { milliseconds: false })],
    ['Booking type', lookup(bookingTypes, booking.bookingType)],
    ['Participant count', booking.participantCount],
    ['Session duration', booking.durationMinutes == null ? null : booking.durationMinutes + ' min'],
    [released ? 'Recorded cleaning buffer' : 'Cleaning buffer',
      buffer === null ? 'Not recorded' : buffer === undefined ? null : buffer + ' min'],
    [released ? 'Recorded occupied until' : 'Occupied until',
      booking.occupiedUntil === null ? 'Not recorded' : formatTimestamp(booking.occupiedUntil)],
    ['Access pass status', <BookingStatus mapping={accessPassStatuses} value={pass?.effectiveStatus} />],
    ['Pass valid from', formatTimestamp(pass?.validFrom)],
    ['Pass valid until', formatTimestamp(pass?.validUntil)],
  ];
  if (expiry || ['PENDING', 'EXPIRED'].includes(booking.status)) fields.push(['Reservation expiry', formatTimestamp(expiry)]);
  if (workflow) {
    fields.push(['Group phase', regularLabel(workflow.phase)], ['Group round', workflow.roundNumber]);
    if (workflow.invitationExpiresAt) fields.push(['Invitation deadline', formatTimestamp(workflow.invitationExpiresAt)]);
    if (workflow.confirmationExpiresAt) fields.push(['Confirmation deadline', formatTimestamp(workflow.confirmationExpiresAt)]);
  }
  return <>
    <Fields items={fields} />
    {group && <section className="mt-4">
      <h4 className="mb-2 text-sm font-semibold">Group participants</h4>
      <ParticipantDetails participants={booking.participants} />
    </section>}
  </>;
}

function Transactions({ title, records, dateField }) {
  return <section className="mt-4">
    <h4 className="mb-2 text-sm font-semibold">{title}</h4>
    {!records?.length ? <p className="text-sm text-adm-muted">No verified transactions available.</p> :
      <ul className="divide-y divide-adm-line rounded-lg border border-adm-line">
        {records.map(record => <li key={record.id} className="space-y-1 p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <span>{record.method ? lookup(paymentMethods, record.method) : lookup(refundDestinations, record.destination)}</span>
            <strong>{formatMoney(record.amount)}</strong>
          </div>
          <p className="text-xs text-adm-muted">{formatTimestamp(record[dateField])}</p>
          <p className="break-all font-mono text-xs text-adm-muted">{record.id}</p>
        </li>)}
      </ul>}
  </section>;
}

function Payment({ booking }) {
  const { payment, refund } = booking;
  const fields = [
    ['Booking amount', formatMoney(payment?.originalAmount ?? booking.totalAmount)],
    ['Collected amount', formatMoney(payment?.collectedAmount)],
    ['Payment method', lookup(paymentMethods, payment?.method)],
    ['Payment status', <BookingStatus mapping={paymentStatuses} value={booking.paymentStatus} />],
    ['Settlement evidence', regularLabel(payment?.evidenceStatus)],
  ];
  if (payment?.settledAt || booking.paymentStatus === 'COMPLETED') fields.push(['Settled at', formatTimestamp(payment?.settledAt)]);
  if (payment?.hasUnattributedPayHereSuccess) fields.push(['PayHere evidence', 'Unattributed success recorded']);
  const hasRefund = refund && refund.evidenceStatus !== 'NOT_APPLICABLE';
  return <>
    <Fields items={fields} />
    <Transactions title="Verified payments" records={payment?.records} dateField="paidAt" />
    {booking.bookingType === 'SHARED' && <section className="mt-4">
      <h4 className="mb-2 text-sm font-semibold">Participant payments</h4>
      <ParticipantDetails participants={booking.participants} payment />
    </section>}
    {hasRefund && <section className="mt-4">
      <h4 className="mb-2 text-sm font-semibold">Refund information</h4>
      <Fields items={[
        ['Refund evidence', regularLabel(refund.evidenceStatus)], ['Refund status', regularLabel(refund.processingStatus)],
        ['Refunded amount', formatMoney(refund.totalRefundedAmount)], ['Refund destination', lookup(refundDestinations, refund.destination)],
      ]} />
      <Transactions title="Verified refunds" records={refund.records} dateField="creditedAt" />
    </section>}
  </>;
}

function BookingActivity({ booking }) {
  const { cancellation, payment, refund } = booking;
  const entries = [
    ['Booking created', booking.createdAt],
    ['Booking confirmed', booking.confirmedAt],
    ['Access pass issued', booking.accessPass?.issuedAt],
    ['Group ready', booking.groupWorkflow?.readyAt],
    ['Booking cancelled', cancellation?.cancelledAt, cancellation?.reason],
    ['Booking expired', booking.expiredAt],
    ...(payment?.records ?? []).map(record => ['Payment recorded', record.paidAt, formatMoney(record.amount), record.id]),
    ...(refund?.records ?? []).map(record => ['Refund credited', record.creditedAt, formatMoney(record.amount), record.id]),
  ].filter(([, time]) => Number.isFinite(timestamp(time))).sort((a, b) => timestamp(a[1]) - timestamp(b[1]));
  return <>
    {entries.length ? <ol className="space-y-2">
      {entries.map(([label, time, note, reference], index) => <li key={reference ?? label + index}
        className="rounded-lg border border-adm-line border-l-2 border-l-adm-lime/50 bg-adm-chip/40 p-3 text-sm">
        <strong>{label}</strong>
        <p className="mt-1 text-xs text-adm-muted">{formatTimestamp(time)}</p>
        {note && <p className="mt-1">{note}</p>}
        {reference && <p className="mt-1 break-all font-mono text-xs text-adm-muted">{reference}</p>}
      </li>)}
    </ol> : <p className="text-sm text-adm-muted">No timestamped activity available.</p>}
    {cancellation?.cancelled && <div className="mt-4"><Fields items={[
      ['Cancelled at', formatTimestamp(cancellation.cancelledAt)],
      ['Cancellation type', regularLabel(cancellation.type)],
      ['Cancellation reason', cancellation.reason],
    ]} /></div>}
    {booking.status === 'EXPIRED' && !booking.expiredAt && <p className="mt-3 text-sm text-adm-muted">Expired · timestamp unavailable</p>}
  </>;
}

const tabs = [['overview', 'Overview', CalendarDays], ['payment', 'Payment', CreditCard], ['activity', 'Activity', Activity]];

export default function BookingDetails({ resource, bookingId, onClose }) {
  const [tab, setTab] = useState('overview');
  const [copyStatus, setCopyStatus] = useState('');
  const booking = resource.data;
  async function copyId() {
    try {
      await navigator.clipboard.writeText(bookingId);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Copy unavailable. Select the reference to copy it.');
    }
  }
  function moveTab(event, index) {
    const target = { ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length,
      Home: 0, End: tabs.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setTab(tabs[target][0]);
    document.getElementById('booking-tab-' + tabs[target][0])?.focus();
  }
  return <AdminDialog id="booking-details" labelledBy="booking-details-title" onDismiss={onClose}
    className="booking-details-drawer overflow-hidden">
    <div className="flex h-full flex-col border-l border-adm-line bg-adm-card">
      <header className="shrink-0 border-b border-adm-line bg-adm-card p-4 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="booking-details-title" className="text-lg font-semibold">Booking details</h3>
            <p className="mt-1 font-mono text-xs text-adm-lime">{bookingId.slice(0, 8)}…</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" aria-label="Copy full booking ID" title="Copy full booking ID" onClick={copyId}
              className="grid size-10 place-items-center rounded-lg border border-adm-line hover:text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime"><Copy aria-hidden="true" size={16} /></button>
            <button type="button" data-dialog-focus aria-label="Close booking details" onClick={onClose}
              className="grid size-10 place-items-center rounded-lg border border-adm-line hover:text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime"><X aria-hidden="true" size={18} /></button>
          </div>
        </div>
        <p role="status" className="text-xs text-adm-muted">{copyStatus}</p>
        {booking && <div className="mt-3 flex flex-wrap gap-2">
          <BookingStatus mapping={bookingStatuses} value={booking.status} />
          <span className="inline-flex items-center gap-1.5 text-xs text-adm-muted">Payment <BookingStatus mapping={paymentStatuses} value={booking.paymentStatus} /></span>
        </div>}
        {booking && <div role="tablist" aria-label="Booking detail sections" className="mt-3 flex gap-1 rounded-lg border border-adm-line bg-adm-chip p-0.5">
          {tabs.map(([id, label, Icon], index) => <button key={id} id={'booking-tab-' + id} type="button"
            role="tab" aria-selected={tab === id} aria-controls="booking-detail-panel" tabIndex={tab === id ? 0 : -1}
            onKeyDown={event => moveTab(event, index)} onClick={() => setTab(id)}
            className={`flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-adm-lime ${tab === id ? 'bg-adm-lime/15 text-adm-lime' : 'text-adm-muted hover:text-white'}`}>
            <Icon aria-hidden="true" size={15} />{label}
          </button>)}
        </div>}
      </header>
      <div className="portal-scrollbar min-h-0 flex-1 overflow-y-auto p-4 sm:p-5" key={tab}>
        <BookingNotice resource={resource} label="booking details" />
        {booking && <div id="booking-detail-panel" role="tabpanel" aria-labelledby={'booking-tab-' + tab} tabIndex={0}>
          <section aria-label="Session" className="mb-4 rounded-xl border border-adm-lime/20 bg-adm-lime/5 p-3">
            <p className="text-xs font-semibold text-adm-lime">{formatDate(booking.sessionStart)}</p>
            <p className="mt-1 font-semibold tabular-nums">{formatSessionTimes(booking.sessionStart, booking.sessionEnd)}</p>
            <p className="mt-1 break-words text-sm text-adm-muted">{[booking.podName, booking.podLocation].filter(Boolean).join(' · ') || 'Pod unavailable'}</p>
          </section>
          {tab === 'overview' && <Overview booking={{ ...booking, id: bookingId }} />}
          {tab === 'payment' && <Payment booking={booking} />}
          {tab === 'activity' && <BookingActivity booking={booking} />}
        </div>}
      </div>
    </div>
  </AdminDialog>;
}
