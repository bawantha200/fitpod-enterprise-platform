import { useEffect, useMemo, useState } from 'react';
import { addDays, dateKey, isDateKey } from '../models/bookingDates.js';
import { buildCalendar } from '../models/bookingCalendar.js';
import { bookingSummary, loadMockBookingSchedule, schedulingSettings } from '../models/bookingModel.js';
import {
  bookingDateRange, defaultFilters, defaultSort,
  filterBookings, paginateBookings, sortBookings,
} from '../models/bookingQueries.js';
import useBookingExport from './useBookingExport.js';

const emptySchedule = { bookings: [], maintenance: [], settings: schedulingSettings };

function useBookingManagement(loadSchedule = loadMockBookingSchedule) {
  const [resource, setResource] = useState({ status: 'loading', data: emptySchedule });
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [filters, setFilters] = useState(defaultFilters);
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState(null);
  const [calendarDate, setCalendarDate] = useState(() => dateKey(Date.now()));
  const [calendarView, setCalendarView] = useState('day');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await loadSchedule({ now: Date.now(), signal: controller.signal });
        if (!controller.signal.aborted) setResource({ status: 'ready', data });
      } catch {
        if (!controller.signal.aborted) setResource({ status: 'error', data: emptySchedule });
      }
    }
    load();
    return () => controller.abort();
  }, [attempt, loadSchedule]);

  useEffect(() => {
    const updateClock = () => setNow(Date.now());
    const timer = window.setInterval(updateClock, 15_000);
    window.addEventListener('focus', updateClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateClock);
    };
  }, []);

  const { data, status: loadStatus } = resource;
  const { bookings } = data;
  const bookingExport = useBookingExport(bookings);
  const dateRange = useMemo(() => bookingDateRange(filters, now), [filters, now]);
  const filteredBookings = useMemo(
    () => sortBookings(filterBookings(bookings, filters, dateRange), sort),
    [bookings, dateRange, filters, sort],
  );
  const pagination = paginateBookings(filteredBookings, page, pageSize);
  const summary = useMemo(() => bookingSummary(bookings, now), [bookings, now]);
  const selectedBooking = selectedId === null ? null : bookings.find(({ id }) => id === selectedId) ?? null;
  const calendar = useMemo(
    () => loadStatus === 'ready' ? buildCalendar(calendarDate, calendarView, data, now) : [],
    [calendarDate, calendarView, data, loadStatus, now],
  );

  function updateFilter(name, value) {
    setFilters((previous) => ({ ...previous, [name]: value }));
    setPage(1);
  }

  function resetFilters() {
    setFilters(defaultFilters);
    setPage(1);
  }

  function updateSort(field) {
    setSort((previous) => ({
      field,
      direction: previous.field === field && previous.direction === 'desc' ? 'asc' : 'desc',
    }));
    setPage(1);
  }

  function changePageSize(value) {
    setPageSize(value);
    setPage(1);
  }

  function navigateCalendar(direction) {
    const step = calendarView === 'week' ? 7 : 1;
    setCalendarDate((previous) => addDays(previous, direction * step));
  }

  function retry() {
    setResource({ status: 'loading', data: emptySchedule });
    setAttempt((previous) => previous + 1);
  }

  return {
    loadStatus, retry, summary, filters, dateError: dateRange.error, updateFilter, resetFilters,
    sort, updateSort, filteredCount: filteredBookings.length, pagination, pageSize, setPage, changePageSize,
    selectedBooking, selectBooking: setSelectedId, bookingExport,
    calendar, calendarDate, calendarView, setCalendarView, navigateCalendar, settings: data.settings,
    selectCalendarDate: (date) => { if (isDateKey(date)) setCalendarDate(date); },
    goToToday: () => setCalendarDate(dateKey(Date.now())),
  };
}

export default useBookingManagement;
