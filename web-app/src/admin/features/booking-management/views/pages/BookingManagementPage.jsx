import { Download } from 'lucide-react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import useBookingManagement from '../../viewmodels/useBookingManagement';
import BookingFilters from '../components/BookingFilters';
import BookingExportDialog from '../components/BookingExportDialog';
import BookingReservations from '../components/BookingReservations';
import BookingNotice from '../components/BookingNotice';
import { BookingDetails, CalendarOverview } from '../components/BookingExtras';
import StatCard from '../../../../components/StatCard';
import { BOOKING_CALENDAR_HASH } from '../../../../layout/adminMenu';

const summaryCards = [
  ['total', 'Total Bookings'], ['upcoming', 'Upcoming'], ['completed', 'Completed'],
  ['pending', 'Pending'], ['cancelled', 'Cancelled'], ['expired', 'Expired'],
];

function BookingManagementPage() {
  const booking = useBookingManagement();
  const { hash, key } = useLocation();

  useEffect(() => {
    if (hash !== BOOKING_CALENDAR_HASH) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.focus());
    return () => cancelAnimationFrame(frame);
  }, [hash, key]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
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
          aria-haspopup="dialog"
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-adm-lime px-3.5 text-sm font-bold text-black hover:bg-adm-lime/85 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime disabled:opacity-45 sm:w-auto"
        >
          <Download aria-hidden="true" size={16} /> Export Bookings
        </button>
      </header>

      <section aria-label="Booking summary" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {summaryCards.map(([key, label]) => <StatCard key={key} label={label} value={booking.summary.data?.[key] ?? '—'} />)}
      </section>
      <BookingNotice resource={booking.summary} label="booking summary" />
      <BookingFilters filters={booking.filters} dateError={booking.dateError} onFilterChange={booking.updateFilter} onReset={booking.resetFilters} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.36fr)]">
        <BookingReservations
          resource={booking.reservations}
          pagination={booking.pagination}
          filteredCount={booking.filteredCount}
          total={booking.summary.data?.total}
          pageSize={booking.pageSize}
          sort={booking.sort}
          selectedId={booking.selectedId}
          dateError={booking.dateError}
          onPage={booking.setPage}
          onPageSize={booking.changePageSize}
          onSort={booking.updateSort}
          onSelect={booking.selectBooking}
          onReset={booking.resetFilters}
        />
        <CalendarOverview
          days={booking.calendarDays}
          date={booking.calendarDate}
          view={booking.calendarView}
          resource={booking.calendar}
          pods={booking.pods}
          podId={booking.podId}
          onPodChange={booking.setPodId}
          selectedId={booking.selectedId}
          onChangeView={booking.setCalendarView}
          onNavigate={booking.navigateCalendar}
          onDateSelect={booking.selectCalendarDate}
          onToday={booking.goToToday}
          onSelectBooking={booking.selectBooking}
        />
      </div>
      {booking.selectedId && <BookingDetails resource={booking.details} bookingId={booking.selectedId} onClose={() => booking.selectBooking(null)} />}
      {booking.bookingExport.report && <BookingExportDialog {...booking.bookingExport} />}
    </div>
  );
}

export default BookingManagementPage;
