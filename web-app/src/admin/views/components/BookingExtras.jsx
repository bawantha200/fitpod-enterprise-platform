import { ArrowLeft, ArrowRight, CalendarDays } from 'lucide-react';
import { calendarStatuses } from '../../models/bookingCalendar.js';
import { formatDay, formatDate, formatSessionTimes, formatTimestamp, sessionDuration } from '../../models/bookingDates.js';
import {
  accessPassStatuses, bookingStatuses, bookingTypes, formatMoney, invitationStatuses, lookup,
  participantCollections, participantRoles, paymentMethods, paymentStatuses, statusDisplay,
} from '../../models/bookingModel.js';
import StatusPill from './StatusPill';

function BookingStatus({ mapping, value }) {
  const { label, tone } = statusDisplay(mapping, value);
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

function ParticipantTable({ participants, count }) {
  if (!participants?.length) return <p className="text-sm text-adm-muted">Participant details and collections are unavailable.</p>;
  const { total, incomplete } = participantCollections(participants);
  const missing = Number.isFinite(count) && participants.length < count;
  return (
    <>
      <div role="region" aria-label="Scrollable participant table" tabIndex={0} className="max-w-full overflow-x-auto rounded-lg border border-adm-line focus-visible:outline-2 focus-visible:outline-adm-lime">
        <table className="w-full min-w-[580px] text-left text-sm">
          <thead className="bg-adm-chip text-xs text-adm-muted">
            <tr>
              {['Participant', 'Role', 'Invitation status', 'Payment status', 'Paid amount'].map((label) => (
                <th scope="col" className="px-3 py-2.5" key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {participants.map((participant) => (
              <tr key={participant.id} className="border-t border-adm-line">
                <th scope="row" className="px-3 py-2.5 font-medium">{participant.name || 'Unavailable'}</th>
                <td className="px-3 py-2.5">{lookup(participantRoles, participant.role)}</td>
                <td className="px-3 py-2.5"><BookingStatus mapping={invitationStatuses} value={participant.invitationStatus} /></td>
                <td className="px-3 py-2.5"><BookingStatus mapping={paymentStatuses} value={participant.paymentStatus} /></td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{formatMoney(participant.paidAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm">
        {incomplete || missing ? 'Recorded collections' : 'Total collected'}{' '}
        <strong className="tabular-nums">{formatMoney(total)}</strong>
      </p>
      {(incomplete || missing) && <p className="mt-1 text-xs text-adm-muted">Some participant payment amounts are unavailable.</p>}
    </>
  );
}

function BookingDetailsContent({ booking }) {
  const group = booking.bookingType === 'SHARED';
  const pass = booking.accessPass;
  const fields = [
    [group ? 'Organizer' : 'Customer', booking.customerName],
    ['Email', booking.customerEmail],
    ['Booked On', formatTimestamp(booking.createdAt)],
    ['Session date', formatDate(booking.sessionStart)],
    ['Session start and end', formatSessionTimes(booking.sessionStart, booking.sessionEnd)],
    ['Session duration', sessionDuration(booking.sessionStart, booking.sessionEnd)],
    ['Booking type', lookup(bookingTypes, booking.bookingType)],
    ['Participant count', booking.participantCount],
    ['Total amount', formatMoney(booking.totalAmount)],
    ['Booking status', <BookingStatus mapping={bookingStatuses} value={booking.status} />],
    ['Payment status', <BookingStatus mapping={paymentStatuses} value={booking.paymentStatus} />],
    ['Payment method', lookup(paymentMethods, booking.paymentMethod)],
    ['Access Pass status', <BookingStatus mapping={accessPassStatuses} value={pass?.status} />],
    ['Pass valid from', formatTimestamp(pass?.validFrom)],
    ['Pass valid until', formatTimestamp(pass?.validUntil)],
  ];
  if (booking.paidAt || booking.paymentStatus === 'COMPLETED') fields.push(['Paid At', formatTimestamp(booking.paidAt)]);
  if (booking.holdExpiresAt || booking.status === 'PENDING' || booking.status === 'EXPIRED') {
    fields.push(['Hold expiry', formatTimestamp(booking.holdExpiresAt)]);
  }
  if (booking.cancelledAt || booking.cancellationReason || booking.status === 'CANCELLED') {
    fields.push(['Cancelled At', formatTimestamp(booking.cancelledAt)], ['Cancellation reason', booking.cancellationReason]);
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
          <ParticipantTable participants={booking.participants} count={booking.participantCount} />
        </section>
      )}
    </>
  );
}

export function BookingDetails({ booking, headingRef }) {
  return (
    <section id="booking-details" aria-labelledby="booking-details-title" className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
      <h3
        id="booking-details-title"
        ref={headingRef}
        tabIndex={-1}
        className="scroll-mt-4 rounded font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime"
      >
        Booking details{booking && <span className="ml-2 text-adm-lime">{booking.id}</span>}
      </h3>
      {booking ? <BookingDetailsContent booking={booking} /> : (
        <p className="mt-2 text-sm text-adm-muted">Select a reservation or calendar booking to view its details.</p>
      )}
    </section>
  );
}

const calendarButton = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-adm-line bg-adm-chip px-2.5 text-xs font-semibold hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime sm:min-h-9 sm:min-w-0';

function ScheduleInterval({ interval, selectedId, onSelect }) {
  const { booking, kind, label, durations, start, end } = interval;
  const status = calendarStatuses[kind];
  const contents = (
    <>
      <span className="block text-xs font-semibold tabular-nums">{formatSessionTimes(start, end)}</span>
      <span className="mt-0.5 block text-xs">{kind === 'maintenance' && label ? status.label + ' · ' + label : label || status.label}</span>
      {booking && <span className="mt-1 block text-xs font-semibold text-white">{booking.id} · {booking.customerName || 'Unavailable'}</span>}
      {durations?.length > 0 && <span className="mt-1 block text-xs text-adm-muted">{durations.join(', ')} min</span>}
    </>
  );
  const className = 'block w-full rounded-lg border px-2.5 py-1.5 text-left ' + status.color;
  if (!booking) return <div className={className}>{contents}</div>;
  return (
    <button
      type="button"
      className={className + ' hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime ' + (selectedId === booking.id ? 'ring-1 ring-adm-lime' : '')}
      onClick={() => onSelect(booking.id)}
      aria-controls="booking-details"
      aria-pressed={selectedId === booking.id}
    >
      {contents}
    </button>
  );
}

export function CalendarOverview({
  days, date, view, settings, selectedId, onChangeView, onNavigate,
  onDateSelect, onToday, onSelectBooking,
}) {
  const week = view === 'week';
  const count = days.reduce((sum, day) => sum + day.bookingCount, 0);
  return (
    <section aria-labelledby="booking-calendar-title" className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
      <header className="mb-3">
        <h3 id="booking-calendar-title" className="flex items-center gap-2 font-semibold">
          <CalendarDays aria-hidden="true" size={16} className="text-adm-lime" /> Calendar Overview
        </h3>
        <p className="mt-1 text-xs font-semibold text-adm-orange">Simulated availability · Mock data</p>
      </header>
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
        <p className="mt-0.5 text-xs text-adm-muted">{count} scheduled {count === 1 ? 'booking' : 'bookings'} · Colombo time</p>
      </div>
      <ul aria-label="Calendar status legend" className="mb-3 flex flex-wrap gap-1.5">
        {Object.entries(calendarStatuses).filter(([kind]) => kind !== 'confirmed' || days.some(({ intervals }) => intervals.some((interval) => interval.kind === kind))).map(([kind, { label, color }]) => (
          <li key={kind} className={'rounded border px-1.5 py-0.5 text-xs ' + color}>{label}</li>
        ))}
      </ul>
      <p className="mb-3 text-xs text-adm-muted">
        Open {settings.openingTime}–{settings.closingTime} · {settings.cleaningMinutes} min cleaning · {settings.holdMinutes} min holds
      </p>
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
              <ol aria-label={day.label + ' schedule'} className="space-y-1.5">
                {day.intervals.map((interval) => (
                  <li key={interval.id}><ScheduleInterval interval={interval} selectedId={selectedId} onSelect={onSelectBooking} /></li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
