import { useRef } from 'react';
import { Download } from 'lucide-react';
import useBookingManagement from '../../viewmodels/useBookingManagement';
import BookingFilters from '../components/BookingFilters';
import BookingExportDialog from '../components/BookingExportDialog';
import BookingReservations from '../components/BookingReservations';
import { BookingDetails, CalendarOverview } from '../components/BookingExtras';
import StatCard from '../components/StatCard';

const summaryCards = [
  ['total', 'Total Bookings'], ['upcoming', 'Upcoming'], ['completed', 'Completed'],
  ['pending', 'Pending'], ['cancelled', 'Cancelled'], ['expired', 'Expired'],
];

function BookingManagementPage() {
  const booking = useBookingManagement();
  const headingRef = useRef(null);
  const selectedId = booking.selectedBooking?.id;

  function viewDetails(id) {
    booking.selectBooking(id);
    window.requestAnimationFrame(() => headingRef.current?.focus());
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-adm-lime/30 bg-adm-lime/10 px-2 py-1 text-xs font-semibold text-adm-lime">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-adm-lime" /> Mock data
          </p>
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Booking Management</h2>
          <p className="mt-1 text-sm text-adm-muted">Monitor and manage individual and group reservations.</p>
          <p className="mt-1 text-xs text-adm-muted">All times in Sri Lanka (Asia/Colombo)</p>
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            booking.bookingExport.open();
          }}
          disabled={booking.loadStatus !== 'ready'}
          aria-haspopup="dialog"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-adm-lime px-3.5 text-sm font-bold text-black hover:bg-adm-lime/85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime disabled:opacity-45 sm:w-auto"
        >
          <Download aria-hidden="true" size={16} /> Export Bookings
        </button>
      </header>

      {booking.loadStatus === 'loading' && (
        <p role="status" className="rounded-xl border border-adm-line bg-adm-card p-4 text-sm text-adm-muted">Loading mock reservations…</p>
      )}
      {booking.loadStatus === 'error' && (
        <div className="rounded-xl border border-adm-red/40 bg-adm-card p-4 text-sm">
          <p role="alert">Reservations could not be loaded.</p>
          <button type="button" onClick={booking.retry} className="mt-2 rounded font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-4">
            Retry
          </button>
        </div>
      )}
      {booking.loadStatus === 'ready' && (
        <>
          <section aria-label="Booking summary" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {summaryCards.map(([key, label]) => <StatCard key={key} label={label} value={booking.summary[key]} />)}
          </section>
          <BookingFilters filters={booking.filters} dateError={booking.dateError} onFilterChange={booking.updateFilter} onReset={booking.resetFilters} />
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.36fr)]">
            <div className="min-w-0 space-y-4">
              <BookingReservations
                pagination={booking.pagination}
                filteredCount={booking.filteredCount}
                total={booking.summary.total}
                pageSize={booking.pageSize}
                sort={booking.sort}
                selectedId={selectedId}
                dateError={booking.dateError}
                onPage={booking.setPage}
                onPageSize={booking.changePageSize}
                onSort={booking.updateSort}
                onSelect={viewDetails}
                onReset={booking.resetFilters}
              />
              <BookingDetails booking={booking.selectedBooking} headingRef={headingRef} />
            </div>
            <CalendarOverview
              days={booking.calendar}
              date={booking.calendarDate}
              view={booking.calendarView}
              settings={booking.settings}
              selectedId={selectedId}
              onChangeView={booking.setCalendarView}
              onNavigate={booking.navigateCalendar}
              onDateSelect={booking.selectCalendarDate}
              onToday={booking.goToToday}
              onSelectBooking={viewDetails}
            />
          </div>
        </>
      )}
      {booking.bookingExport.report && <BookingExportDialog {...booking.bookingExport} />}
    </div>
  );
}

export default BookingManagementPage;
