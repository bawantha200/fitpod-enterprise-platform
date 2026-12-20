import { useEffect, useMemo, useState } from 'react';
import { addDays, dateKey, isDateKey } from '../models/bookingDates.js';
import { calendarDays, createAdminBookingApi, reservationQuery } from '../services/adminBookingApi.js';
import { defaultFilters, defaultSort } from '../models/bookingQueries.js';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import useBookingExport from './useBookingExport.js';
import useBookingResource from './useBookingResource.js';

export default function useBookingManagement() {
  const { session } = useAdminSession();
  const api = useMemo(() => createAdminBookingApi(session.request), [session]);
  const [today, setToday] = useState(() => dateKey(Date.now()));
  const [filters, setFilters] = useState(defaultFilters);
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, selectBooking] = useState(null);
  const [calendarDate, setCalendarDate] = useState(today);
  const [calendarView, setCalendarView] = useState('day');
  const [selectedPodId, setPodId] = useState(null);

  useEffect(() => {
    const update = () => setToday(dateKey(Date.now()));
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, []);

  const query = reservationQuery(filters, sort, page, pageSize, Date.parse(today + 'T00:00:00Z'));
  const summary = useBookingResource(api.summary, {});
  const reservations = useBookingResource(api.reservations, query.params ?? null, 250);
  const details = useBookingResource(api.details, selectedId ? { id: selectedId } : null);
  const pods = useBookingResource(api.pods, {});
  const podId = pods.data?.find(pod => pod.id === selectedPodId)?.id ?? pods.data?.[0]?.id;
  const calendar = useBookingResource(api.calendar, podId ? { podId, date: calendarDate, view: calendarView } : null);
  const bookingExport = useBookingExport(api);

  const { items = [], filteredTotal = 0, page: pageNumber = page } = reservations.data ?? {};
  const offset = (pageNumber - 1) * pageSize;
  const pagination = {
    records: items, pageNumber, totalPages: Math.max(1, Math.ceil(filteredTotal / pageSize)),
    first: items.length ? offset + 1 : 0, last: items.length ? offset + items.length : 0,
  };

  function updateFilter(name, value) {
    setFilters(previous => ({ ...previous, [name]: value }));
    setPage(1);
  }

  function updateSort(field) {
    setSort(previous => ({ field, direction: previous.field === field && previous.direction === 'desc' ? 'asc' : 'desc' }));
    setPage(1);
  }

  return {
    summary, reservations, details, pods, podId, setPodId, calendar, calendarDays: calendarDays(calendar.data),
    filters, dateError: query.error, updateFilter, resetFilters: () => { setFilters(defaultFilters); setPage(1); },
    sort, updateSort, filteredCount: filteredTotal, pagination, pageSize, setPage,
    changePageSize: value => { setPageSize(value); setPage(1); },
    selectedId, selectBooking, bookingExport, calendarDate, calendarView, setCalendarView,
    navigateCalendar: direction => setCalendarDate(previous => addDays(previous, direction * (calendarView === 'week' ? 7 : 1))),
    selectCalendarDate: date => { if (isDateKey(date)) setCalendarDate(date); },
    goToToday: () => setCalendarDate(dateKey(Date.now())),
  };
}
