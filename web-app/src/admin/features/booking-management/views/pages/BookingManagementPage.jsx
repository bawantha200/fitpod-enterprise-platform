import { CalendarClock, CalendarDays, CalendarRange, CalendarX, CircleCheck, Clock, Download, List, TimerOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import AvailabilityPage from '../../../availability/views/AvailabilityPage';
import useBookingManagement from '../../viewmodels/useBookingManagement';
import BookingFilters from '../components/BookingFilters';
import BookingExportDialog from '../components/BookingExportDialog';
import BookingReservations from '../components/BookingReservations';
import BookingNotice from '../components/BookingNotice';
import { CalendarOverview } from '../components/BookingExtras';
import BookingDetails from '../components/BookingDetails';
import { BOOKING_CALENDAR_HASH } from '../../../../layout/adminMenu';

const summaryCards = [
  ['total', 'Total Bookings', 'all', CalendarDays, 'text-adm-lime'],
  ['upcoming', 'Upcoming', 'CONFIRMED', CalendarClock, 'text-sky-300'],
  ['completed', 'Completed', 'COMPLETED', CircleCheck, 'text-adm-green'],
  ['pending', 'Pending', 'PENDING', Clock, 'text-adm-orange'],
  ['cancelled', 'Cancelled', 'CANCELLED', CalendarX, 'text-adm-red'],
  ['expired', 'Expired', 'EXPIRED', TimerOff, 'text-adm-muted'],
];
const views = [['list', 'List View', List], ['agenda', 'Agenda View', CalendarDays], ['schedule', 'Schedule View', CalendarRange]];

function BookingManagementPage() {
  const { hash, key, search } = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(search);
  const requested = params.get('view');
  const view = requested === 'schedule' || requested === 'agenda' ? requested
    : !requested && hash === BOOKING_CALENDAR_HASH ? 'agenda' : 'list';
  const [visited, setVisited] = useState(() => [view]);
  const mountedViews = visited.includes(view) ? visited : [...visited, view];
  if (mountedViews !== visited) setVisited(mountedViews);
  const booking = useBookingManagement(view, mountedViews);

  function selectView(next) {
    if (next === view) return;
    const query = new URLSearchParams(search);
    if (next === 'list') query.delete('view');
    else query.set('view', next);
    navigate({ search: query.toString() }, { preventScrollReset: true });
  }

  function fullBookingLink(id) {
    const query = new URLSearchParams(search);
    query.set('view', 'schedule');
    query.set('bookingId', id);
    return { pathname: '/admin/bookings', search: query.toString() };
  }

  useEffect(() => {
    if (view !== 'agenda' || hash !== BOOKING_CALENDAR_HASH) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.focus());
    return () => cancelAnimationFrame(frame);
  }, [view, hash, key]);

  return (
    <div className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight md:text-3xl">Booking Management</h2>
          <p className="mt-1 text-sm text-adm-muted">Manage reservations, availability and gym schedules.</p>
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

      <section aria-label="Booking summary" className="portal-scrollbar overflow-x-auto pb-1" style={{ overflowX: 'auto' }}>
        <div className="grid min-w-[810px] grid-cols-6 gap-2.5">
          {summaryCards.map(([key, label, status, Icon, color]) => {
            const active = booking.filters.status === status;
            return <button key={key} type="button" aria-pressed={active}
              onClick={() => { booking.updateFilter('status', status); selectView('list'); }}
              className={`flex min-h-[76px] items-center justify-between gap-2 rounded-xl border px-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ${active ? 'border-adm-lime/45 bg-adm-lime/8' : 'border-adm-line bg-adm-card hover:border-adm-lime/35'}`}>
              <span><span className="block whitespace-nowrap text-xs text-adm-muted">{label}</span>
                <span className="mt-1 block text-xl font-bold tabular-nums">{booking.summary.data?.[key] ?? '—'}</span></span>
              <Icon aria-hidden="true" size={20} className={color + ' shrink-0'} />
            </button>;
          })}
        </div>
      </section>
      <BookingNotice resource={booking.summary} label="booking summary" />
      <div role="group" aria-label="Booking view" className="inline-flex max-w-full rounded-lg border border-adm-line bg-adm-chip p-0.5">
        {views.map(([value, label, Icon]) => (
          <button key={label} type="button" aria-pressed={view === value} onClick={() => selectView(value)}
            className={`inline-flex min-h-9 min-w-0 items-center gap-1 rounded-md px-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-adm-lime sm:gap-2 sm:px-3 sm:text-sm ${view === value ? 'bg-adm-lime/15 text-adm-lime' : 'text-adm-muted hover:text-white'}`}>
            <Icon aria-hidden="true" size={16} className="shrink-0" />{label}
          </button>
        ))}
      </div>
      {mountedViews.includes('list') && <div hidden={view !== 'list'} className="space-y-4">
        <BookingFilters filters={booking.filters} dateError={booking.dateError} onFilterChange={booking.updateFilter}
          onApply={booking.applyFilters} onReset={booking.resetFilters} />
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
      </div>}
      {mountedViews.includes('agenda') && <div hidden={view !== 'agenda'}><CalendarOverview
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
        /></div>}
      {mountedViews.includes('schedule') && <div hidden={view !== 'schedule'} className="space-y-5">
        <AvailabilityPage schedule={booking.schedule} active={view === 'schedule'} details={booking.details}
          fullBookingLink={fullBookingLink} fullDrawerOpen={Boolean(booking.selectedId)} />
      </div>}
      {booking.selectedId && <BookingDetails key={booking.selectedId} resource={booking.details} bookingId={booking.selectedId}
        onClose={() => {
          booking.schedule.selectBooking(null);
          booking.selectBooking(null);
        }} />}
      {booking.bookingExport.report && <BookingExportDialog {...booking.bookingExport} />}
    </div>
  );
}

export default BookingManagementPage;
