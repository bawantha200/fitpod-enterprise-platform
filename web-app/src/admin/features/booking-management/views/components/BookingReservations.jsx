import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown } from 'lucide-react';
import { formatDate, formatSessionTimes } from '../../models/bookingDates.js';
import {
  bookingStatuses, bookingTypes, formatMoney, lookup, paymentStatuses, statusDisplay,
} from '../../models/bookingModel.js';
import { pageSizes } from '../../models/bookingQueries.js';
import StatusPill from '../../../../components/StatusPill';
import BookingNotice from './BookingNotice';

const columns = [
  ['Booking ID / Customer'],
  ['Session Date / Time', 'sessionStart'],
  ['Booking Type / Participants'],
  ['Total Amount (LKR)', 'totalAmount'],
  ['Booking Status'],
  ['Payment Status'],
  ['Details'],
];

const cellClass = 'px-3 py-2 align-middle';
const buttonClass = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-adm-line bg-adm-chip px-2.5 text-xs font-semibold hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-45 disabled:hover:border-adm-line sm:min-h-9 sm:min-w-0';

function SortHeader({ column: [label, field], sort, onSort }) {
  const active = field && field === sort.field;
  const Icon = active ? (sort.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      className="whitespace-nowrap px-3 py-2.5 font-semibold"
      aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
    >
      {field ? (
        <button type="button" onClick={() => onSort(field)} className="inline-flex items-center gap-1.5 rounded hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime">
          {label}
          <Icon aria-hidden="true" size={13} className={active ? 'text-adm-lime' : ''} />
        </button>
      ) : label}
    </th>
  );
}

function ReservationRow({ booking, selected, onSelect }) {
  const status = statusDisplay(bookingStatuses, booking.status);
  const payment = statusDisplay(paymentStatuses, booking.paymentStatus);
  return (
    <tr onClick={event => {
      const action = event.currentTarget.querySelector('button');
      action.focus({ preventScroll: true });
      onSelect(booking.id);
    }} className={'cursor-pointer border-b border-adm-line ' + (selected ? 'bg-adm-lime/10' : 'hover:bg-white/3')}>
      <th scope="row" className={cellClass + ' font-normal ' + (selected ? 'border-l-2 border-adm-lime' : 'border-l-2 border-transparent')}>
        <span className="block font-mono text-xs font-semibold text-white" title={booking.id}>{booking.id.slice(0, 8)}…</span>
        <span className="block text-xs text-adm-muted">{booking.customerName || 'Unavailable'}</span>
      </th>
      <td className={cellClass + ' whitespace-nowrap'}>
        <span className="block">{formatDate(booking.sessionStart)}</span>
        <span className="text-xs tabular-nums text-adm-muted">{formatSessionTimes(booking.sessionStart, booking.sessionEnd)}</span>
      </td>
      <td className={cellClass}>
        <span className="block">{lookup(bookingTypes, booking.bookingType)}</span>
        <span className="text-xs text-adm-muted">
          {booking.participantCount == null ? 'Unavailable' : booking.participantCount + (booking.participantCount === 1 ? ' person' : ' people')}
        </span>
      </td>
      <td className={cellClass + ' whitespace-nowrap tabular-nums'}>{formatMoney(booking.totalAmount)}</td>
      <td className={cellClass}><StatusPill tone={status.tone}>{status.label}</StatusPill></td>
      <td className={cellClass}>
        <StatusPill tone={payment.tone}>{payment.label}</StatusPill>
        {booking.paymentOutcomes?.length > 0 && <div className="mt-1 text-xs text-adm-muted">
          Attempts: {booking.paymentOutcomes.map(value => statusDisplay(paymentStatuses, value).label).join(', ')}
        </div>}
      </td>
      <td className={cellClass}>
        <button
          type="button"
          aria-label={'View Details for ' + booking.id}
          aria-controls="booking-details"
          aria-haspopup="dialog"
          aria-pressed={selected}
          onClick={event => { event.stopPropagation(); onSelect(booking.id); }}
          className="min-h-11 whitespace-nowrap rounded px-1 font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-adm-lime sm:min-h-9"
        >
          View Details
        </button>
      </td>
    </tr>
  );
}

function BookingReservations({
  pagination, resource, filteredCount, total, pageSize, sort, selectedId,
  dateError, onPage, onPageSize, onSort, onSelect, onReset,
}) {
  const { records, pageNumber, totalPages, first, last } = pagination;
  return (
    <section aria-labelledby="reservations-title" className="min-w-0 rounded-xl border border-adm-line bg-adm-card">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5">
        <h3 id="reservations-title" className="font-semibold">Reservations</h3>
        <div className="flex flex-wrap items-center gap-3">
          {resource.status === 'ready' && <p role="status" className="text-xs text-adm-muted">{filteredCount} matching{total == null ? '' : ` · ${total} total`}</p>}
          <button type="button" onClick={() => onSort('createdAt')} className={buttonClass}
            aria-label={sort.field === 'createdAt' && sort.direction === 'desc' ? 'Sort by Booked On, oldest first' : 'Sort by Booked On, newest first'}>
            Booked On {sort.field !== 'createdAt' ? <ArrowUpDown aria-hidden="true" size={13} />
              : sort.direction === 'asc' ? <ArrowUp aria-hidden="true" size={13} className="text-adm-lime" />
                : <ArrowDown aria-hidden="true" size={13} className="text-adm-lime" />}
          </button>
        </div>
      </header>
      {records.length ? (
        <div role="region" aria-label="Scrollable reservations table" tabIndex={0} style={{ overflowX: 'auto' }}
          className="portal-scrollbar focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime">
          <table className="w-full min-w-[750px] text-left text-sm">
            <thead className="bg-adm-chip text-xs text-adm-muted">
              <tr>{columns.map((column) => <SortHeader key={column[0]} column={column} sort={sort} onSort={onSort} />)}</tr>
            </thead>
            <tbody>
              {records.map((booking) => (
                <ReservationRow key={booking.id} booking={booking} selected={selectedId === booking.id} onSelect={onSelect} />
              ))}
            </tbody>
          </table>
        </div>
      ) : ['error', 'loading'].includes(resource.status) ? <BookingNotice resource={resource} label="reservations" /> : (
        <div className="border-t border-adm-line p-6 text-center text-sm text-adm-muted">
          {dateError ? 'Complete the custom date range to see matching reservations.'
            : filteredCount > 0 ? 'This page no longer contains reservations.' : 'No reservations match your filters.'}
          {!dateError && (
            <button type="button" onClick={onReset} className="mx-auto mt-2 block rounded font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-4">
              Clear All Filters
            </button>
          )}
        </div>
      )}
      {filteredCount > 0 && (
        <nav aria-label="Reservations pagination" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
          <label className="flex min-h-9 items-center gap-2 text-adm-muted">
            Rows per page
            <select value={pageSize} onChange={(event) => onPageSize(Number(event.target.value))} className="rounded-md border border-adm-line bg-adm-chip px-2 py-1.5 text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-adm-lime">
              {pageSizes.map((size) => <option key={size}>{size}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" className="text-adm-muted">{first ? `${first}–${last} of ${filteredCount} · ` : ''}Page {pageNumber} of {totalPages}</span>
            <button type="button" className={buttonClass} aria-label="Previous page" disabled={pageNumber <= 1} onClick={() => onPage(pageNumber - 1)}>
              <ArrowLeft aria-hidden="true" size={14} />
            </button>
            <button type="button" className={buttonClass} aria-label="Next page" disabled={pageNumber >= totalPages} onClick={() => onPage(pageNumber + 1)}>
              <ArrowRight aria-hidden="true" size={14} />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}

export default BookingReservations;
