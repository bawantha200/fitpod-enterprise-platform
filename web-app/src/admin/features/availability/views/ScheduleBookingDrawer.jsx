import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import Dialog from '../../../../shared/components/Dialog';
import BookingNotice from '../../booking-management/views/components/BookingNotice';
import { formatTimestamp } from '../../booking-management/models/bookingDates.js';
import { bookingStatuses, bookingTypes, formatMoney, lookup, paymentStatuses, statusDisplay } from '../../booking-management/models/bookingModel.js';

export default function ScheduleBookingDrawer({ booking, details, fullBookingLink, onClose }) {
  const record = details.data;
  const group = booking.bookingType === 'SHARED';
  const cancelled = (record?.status ?? booking.status) === 'CANCELLED';
  const fields = [
    ['Booking reference', booking.id],
    ['Booking status', statusDisplay(bookingStatuses, record?.status ?? booking.status).label],
    ['Customer', record?.customer?.name ?? booking.customerName],
    ['Booking type', lookup(bookingTypes, booking.bookingType)],
    ['Start', formatTimestamp(booking.sessionStart)],
    ['End', formatTimestamp(booking.sessionEnd)],
    [cancelled ? 'Recorded occupancy end' : 'Occupied until', formatTimestamp(booking.occupiedUntil)],
    [cancelled ? 'Recorded buffer' : 'Cleaning buffer', booking.cleaningBufferMinutes == null ? null : `${booking.cleaningBufferMinutes} min`],
    ['Booking price', record ? formatMoney(record.totalAmount) : null],
    ['Payment status', statusDisplay(paymentStatuses, record?.paymentStatus ?? booking.paymentStatus).label],
  ];
  const expiry = record?.holdExpiresAt ?? booking.holdExpiresAt;
  if (expiry) fields.push(['Reservation expiry', formatTimestamp(expiry)]);
  const participants = record?.participants?.filter(person => person.includedInParticipantCount !== false);

  return (
    <Dialog id="schedule-booking" labelledBy="schedule-booking-title" onDismiss={onClose}
      className="inset-y-0 right-0 left-auto m-0 h-[100dvh] max-h-none w-full overflow-y-auto overscroll-contain sm:max-w-md">
      <div className="min-h-full border-l border-adm-line bg-adm-card p-5">
        <header className="flex items-center justify-between gap-3">
          <h3 id="schedule-booking-title" className="text-lg font-semibold">Booking details</h3>
          <button type="button" data-dialog-focus aria-label="Close booking details" onClick={onClose}
            className="grid size-11 place-items-center rounded-lg border border-adm-line hover:bg-adm-chip focus-visible:outline-2 focus-visible:outline-adm-lime">
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <BookingNotice resource={details} label="booking details" />
        <dl className="my-4 grid grid-cols-2 gap-2">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg bg-adm-chip p-2.5">
              <dt className="text-xs text-adm-muted">{label}</dt>
              <dd className="mt-1 break-words text-sm">{value ?? 'Unavailable'}</dd>
            </div>
          ))}
        </dl>
        {group && record && (
          <section className="mb-4">
            <h4 className="mb-2 text-sm font-semibold">Group participants</h4>
            {participants?.length ? <ul className="space-y-1 text-sm">
              {participants.map(person => <li key={person.id}>{person.name || 'Unavailable'}</li>)}
            </ul> : <p className="text-sm text-adm-muted">Participant names unavailable.</p>}
          </section>
        )}
        <Link to={fullBookingLink} preventScrollReset
          className="inline-flex min-h-11 items-center rounded-lg bg-adm-lime px-3 text-sm font-semibold text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime">
          Open in Booking Management
        </Link>
      </div>
    </Dialog>
  );
}
