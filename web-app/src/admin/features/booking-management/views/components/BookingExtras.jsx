import { ArrowLeft, ArrowRight, CalendarDays, X } from 'lucide-react';
import { changeoverSummary } from '../../models/changeoverSummary.js';
import { calendarStatuses } from '../../models/bookingCalendar.js';
import { formatDay, formatDate, formatSessionTimes, formatTimestamp, formatTime } from '../../models/bookingDates.js';
import {
  accessPassStatuses, bookingStatuses, bookingTypes, formatMoney, invitationStatuses, lookup,
  participantRoles, paymentMethods, paymentStatuses, statusDisplay,
} from '../../models/bookingModel.js';
import AdminDialog from '../../../../../shared/components/Dialog';
import BookingNotice from './BookingNotice';
import StatusPill from '../../../../components/StatusPill';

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

function ParticipantTable({ participants }) {
  if (!participants?.length) return <p className="text-sm text-adm-muted">Participant details and collections are unavailable.</p>;
  return (
    <>
      <div role="region" aria-label="Scrollable participant table" tabIndex={0} className="max-w-full overflow-x-auto rounded-lg border border-adm-line focus-visible:outline-2 focus-visible:outline-adm-lime">
        <table className="w-full min-w-[580px] text-left text-sm">
          <thead className="bg-adm-chip text-xs text-adm-muted">
            <tr>
              {['Participant', 'Role', 'Participation', 'Payment', 'Agreed amount', 'Collected', 'Refunded'].map((label) => (
                <th scope="col" className="px-3 py-2.5" key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {participants.map((participant) => (
              <tr key={participant.id} className="border-t border-adm-line">
                <th scope="row" className="px-3 py-2.5 font-medium">{participant.name || 'Unavailable'}
                  {participant.removedReason && <span className="block text-xs text-adm-muted">{regularLabel(participant.removedReason)}</span>}
                </th>
                <td className="px-3 py-2.5">{lookup(participantRoles, participant.role)}</td>
                <td className="px-3 py-2.5"><BookingStatus mapping={participationStates} value={participant.participationStatus} /></td>
                <td className="px-3 py-2.5"><BookingStatus mapping={paymentStatuses} value={participant.paymentStatus} /></td>
                {['agreedAmount', 'collectedAmount', 'refundedAmount'].map(key => (
                  <td key={key} className="whitespace-nowrap px-3 py-2.5 tabular-nums">{formatMoney(participant[key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function BookingDetailsContent({ booking }) {
  const group = booking.bookingType === 'SHARED';
  const { accessPass: pass, payment, cancellation, refund } = booking;
  const fields = [
    [group ? 'Organizer' : 'Customer', booking.customer?.name],
    ['Email', booking.customer?.email],
    ['Pod', booking.podName],
    ['Pod location', booking.podLocation],
    ['Booked On', formatTimestamp(booking.createdAt)],
    ['Session date', formatDate(booking.sessionStart)],
    ['Session start and end', formatSessionTimes(booking.sessionStart, booking.sessionEnd)],
    ['Session duration', booking.durationMinutes == null ? null : `${booking.durationMinutes} min`],
    ['Booking type', lookup(bookingTypes, booking.bookingType)],
    ['Participant count', booking.participantCount],
    ['Total amount', formatMoney(booking.totalAmount)],
    ['Booking status', <BookingStatus mapping={bookingStatuses} value={booking.status} />],
    ['Payment status', <BookingStatus mapping={paymentStatuses} value={booking.paymentStatus} />],
    ['Payment method', lookup(paymentMethods, payment?.method)],
    ['Collected amount', formatMoney(payment?.collectedAmount)],
    ['Settlement evidence', regularLabel(payment?.evidenceStatus)],
    ['Access Pass status', <BookingStatus mapping={accessPassStatuses} value={pass?.effectiveStatus} />],
    ['Pass valid from', formatTimestamp(pass?.validFrom)],
    ['Pass valid until', formatTimestamp(pass?.validUntil)],
  ];
  if (payment?.settledAt || booking.paymentStatus === 'COMPLETED') fields.push(['Settled at', formatTimestamp(payment?.settledAt)]);
  if (payment?.hasUnattributedPayHereSuccess) fields.push(['PayHere evidence', 'Unattributed success recorded']);
  if (booking.holdExpiresAt || booking.status === 'PENDING' || booking.status === 'EXPIRED') {
    fields.push(['Hold expiry', formatTimestamp(booking.holdExpiresAt)]);
  }
  if (cancellation?.cancelled) {
    fields.push(['Cancelled at', formatTimestamp(cancellation.cancelledAt)], ['Cancellation reason', cancellation.reason],
      ['Cancellation type', regularLabel(cancellation.type)]);
  }
  if (refund && refund.evidenceStatus !== 'NOT_APPLICABLE') {
    fields.push(['Refund evidence', regularLabel(refund.evidenceStatus)], ['Refund status', regularLabel(refund.processingStatus)],
      ['Refunded amount', formatMoney(refund.totalRefundedAmount)], ['Refund destination', lookup(refundDestinations, refund.destination)]);
  }
  if (booking.groupWorkflow) {
    fields.push(['Group phase', regularLabel(booking.groupWorkflow.phase)], ['Group round', booking.groupWorkflow.roundNumber]);
  }
  return (
    <>
      <dl className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2 2xl:grid-cols-3">
        {fields.map(([label, value]) => (
          <div className="min-w-0 rounded-lg bg-adm-chip/65 px-3 py-2" key={label}>
            <dt className="mb-1 text-xs text-adm-muted">{label}</dt>
            <dd className="break-words text-sm">{value === '' || value == null ? 'Unavailable' : value}</dd>
          </div>
        ))}
      </dl>
      {group && (
        <section aria-labelledby="booking-participants" className="mt-5">
          <h4 id="booking-participants" className="mb-2 text-sm font-semibold">Group participants</h4>
          <ParticipantTable participants={booking.participants} />
        </section>
      )}
      {[['Verified payments', payment?.records, 'paidAt'], ['Verified refunds', refund?.records, 'creditedAt']].map(([title, records, dateField]) =>
        records?.length ? <section key={title} className="mt-5">
          <h4 className="mb-2 text-sm font-semibold">{title}</h4>
          <ul className="divide-y divide-adm-line rounded-lg border border-adm-line">
            {records.map(record => <li key={record.id} className="flex flex-wrap justify-between gap-2 p-2.5 text-xs">
              <span>{record.method ? lookup(paymentMethods, record.method) : lookup(refundDestinations, record.destination)}</span>
              <span>{formatMoney(record.amount)}</span><span className="text-adm-muted">{formatTimestamp(record[dateField])}</span>
            </li>)}
          </ul>
        </section> : null)}
    </>
  );
}

export function BookingDetails({ resource, bookingId, onClose }) {
  return (
    <AdminDialog id="booking-details" labelledBy="booking-details-title" onDismiss={onClose}
      className="inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl sm:max-w-3xl">
      <div className="rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0"><h3 id="booking-details-title" className="text-lg font-semibold">Booking details</h3>
            <p className="break-all text-xs text-adm-lime">{bookingId}</p></div>
          <button type="button" data-dialog-focus aria-label="Close booking details" onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-lg border border-adm-line hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime">
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <BookingNotice resource={resource} label="booking details" />
        {resource.data && <BookingDetailsContent booking={resource.data} />}
      </div>
    </AdminDialog>
  );
}

const calendarButton = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-adm-line bg-adm-chip px-2.5 text-xs font-semibold hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime sm:min-h-9 sm:min-w-0';
const displayStatuses = {
  ...calendarStatuses,
  cleaning: { ...calendarStatuses.cleaning, label: 'Scheduled cleaning' },
  buffer: { ...calendarStatuses.cleaning, label: 'Changeover buffer' },
  pending: { ...calendarStatuses.unavailable, label: 'Pending reservation' },
  unavailable: { ...calendarStatuses.unavailable, label: 'Unavailable interval' },
};

function ScheduleInterval({ interval, selectedId, onSelect }) {
  const { booking, kind, label, start, end } = interval;
  const status = displayStatuses[kind];
  const contents = (
    <>
      <span className="block text-xs font-semibold tabular-nums">{formatSessionTimes(start, end)}</span>
      <span className="mt-0.5 block text-xs">{label ? status.label + ' · ' + label : status.label}</span>
      {booking && <span className="mt-1 block break-words text-xs font-semibold text-white">{booking.id} · {booking.customerName || 'Unavailable'}</span>}
      {booking?.blocksAvailability === false && <span className="mt-1 block text-xs text-adm-muted">Does not block slots</span>}
    </>
  );
  const className = 'block w-full rounded-lg border px-2.5 py-1.5 text-left ' + status.color;
  if (!booking) return <div className={className}>{contents}</div>;
  return (
    <button
      type="button"
      className={className + ' hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime ' + (selectedId === booking.id ? 'ring-1 ring-adm-lime' : '')}
      onClick={() => onSelect(booking.id)}
      aria-haspopup="dialog"
      aria-controls="booking-details"
      aria-pressed={selectedId === booking.id}
    >
      {contents}
    </button>
  );
}

function CalendarDay({ day, selectedId, onSelect }) {
  const hours = day.operatingHours.map(({ openTime, closeTime }) => `${openTime.slice(0, 5)}–${closeTime.slice(0, 5)}`).join(', ');
  return (
    <>
      <p className="mb-2 text-xs text-adm-muted">{hours ? `Open ${hours}` : 'Closed'}</p>
      {day.scheduleException?.reason && <p className="mb-2 break-words text-xs text-adm-muted">{day.scheduleException.reason}</p>}
      {!day.operationallyAvailable && <p className="mb-2 text-xs text-adm-orange">Pod currently unavailable.</p>}
      {day.intervals.length > 0 && <ol aria-label={day.label + ' schedule'} className="space-y-1.5">
        {day.intervals.map(interval => <li key={interval.id}><ScheduleInterval interval={interval} selectedId={selectedId} onSelect={onSelect} /></li>)}
      </ol>}
      {day.slots.length ? <details className="mt-2 rounded-lg border border-adm-line bg-adm-chip px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime">
          Available slots ({day.slots.length} start times)
        </summary>
        <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs text-adm-muted">
          {day.slots.map(slot => <li key={slot.id} className="border-b border-adm-line pb-1">
            <strong className="text-white">{formatTime(slot.start)}</strong>{' · '}
            {slot.durations.map(({ minutes, end }) => `${minutes} min (to ${formatTime(end)})`).join(', ')}
          </li>)}
        </ul>
      </details> : <p className="mt-2 text-xs text-adm-muted">No available slots.</p>}
    </>
  );
}

export function CalendarOverview({
  days, date, view, resource, pods, podId, onPodChange, selectedId, onChangeView, onNavigate,
  onDateSelect, onToday, onSelectBooking,
}) {
  const week = view === 'week';
  const count = new Set(days.flatMap(day => day.events.map(event => event.id))).size;
  const settings = resource.data?.settings;
  return (
    <section aria-labelledby="booking-calendar-title" className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
      <header className="mb-3">
        <h3 id="booking-calendar-title" tabIndex={-1} className="flex items-center gap-2 font-semibold">
          <CalendarDays aria-hidden="true" size={16} className="text-adm-lime" /> Calendar Overview
        </h3>
      </header>
      <BookingNotice resource={pods} label="pods" />
      {pods.status === 'ready' && (pods.data.length ? <label className="mb-3 block text-xs text-adm-muted">
        Pod
        <select value={podId} onChange={event => onPodChange(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border border-adm-line bg-adm-chip px-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-adm-lime">
          {pods.data.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
        </select>
      </label> : <p className="mb-3 text-sm text-adm-muted">No pods are available.</p>)}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Calendar view and navigation">
        {['day', 'week'].map((option) => (
          <button
            type="button"
            key={option}
            aria-pressed={view === option}
            className={calendarButton + (view === option ? ' border-adm-lime/60 text-adm-lime' : '')}
            onClick={() => onChangeView(option)}
          >
            {option === 'day' ? 'Day' : 'Week'}
          </button>
        ))}
        <button type="button" onClick={onToday} className={calendarButton}>Today</button>
        <button type="button" onClick={() => onNavigate(-1)} aria-label={week ? 'Previous week' : 'Previous day'} className={calendarButton}>
          <ArrowLeft aria-hidden="true" size={14} />
        </button>
        <button type="button" onClick={() => onNavigate(1)} aria-label={week ? 'Next week' : 'Next day'} className={calendarButton}>
          <ArrowRight aria-hidden="true" size={14} />
        </button>
      </div>
      <label className="mt-3 block text-xs text-adm-muted">
        Selected date
        <input
          type="date"
          value={date}
          onChange={(event) => onDateSelect(event.target.value)}
          className="mt-1 block min-h-11 w-full min-w-0 max-w-full rounded-lg border border-adm-line bg-adm-chip px-2 text-sm text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-adm-lime sm:min-h-9"
        />
      </label>
      <div aria-live="polite" className="my-3">
        <p className="text-sm font-semibold">
          {week && days.length ? days[0].label + ' – ' + days[days.length - 1].label : formatDay(date)}
        </p>
        {resource.status === 'ready' && <p className="mt-0.5 text-xs text-adm-muted">{count} scheduled {count === 1 ? 'booking' : 'bookings'} · Colombo time</p>}
      </div>
      <BookingNotice resource={resource} label="calendar" />
      {resource.status === 'ready' && <>
      <ul aria-label="Calendar status legend" className="mb-3 flex flex-wrap gap-1.5">
        {Object.entries(displayStatuses).filter(([kind]) => days.some(({ intervals }) => intervals.some(interval => interval.kind === kind))).map(([kind, { label, color }]) => (
          <li key={kind} className={'rounded border px-1.5 py-0.5 text-xs ' + color}>{label}</li>
        ))}
      </ul>
      {settings && <p className="mb-3 text-xs text-adm-muted">Pod status: {regularLabel(resource.data.pod?.status) ?? 'Unavailable'} · {changeoverSummary(resource.data, week)} · {settings.holdDurationMinutes} min holds</p>}
      <div
        role={week ? 'region' : undefined}
        aria-label={week ? 'Scrollable week schedule' : undefined}
        tabIndex={week ? 0 : undefined}
        className={week ? 'max-w-full overflow-x-auto pb-2 focus-visible:outline-2 focus-visible:outline-adm-lime' : undefined}
      >
        <div className={week ? 'grid min-w-[1140px] grid-cols-7 items-start gap-2' : ''}>
          {days.map((day) => (
            <div key={day.date} className={week ? 'rounded-lg border border-adm-line p-2' : ''}>
              {week && (
                <h4 className={'mb-2 text-xs font-semibold ' + (day.date === date ? 'text-adm-lime' : '')}>
                  {day.label} · {day.bookingCount}
                </h4>
              )}
              <CalendarDay day={day} selectedId={selectedId} onSelect={onSelectBooking} />
            </div>
          ))}
        </div>
      </div>
      </>}
    </section>
  );
}
