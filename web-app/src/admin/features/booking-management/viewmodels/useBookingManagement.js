import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDays, dateKey, isDateKey, startOfWeek } from '../models/bookingDates.js';
import { calendarDays, createAdminBookingApi, reservationQuery } from '../services/adminBookingApi.js';
import { defaultFilters, defaultSort } from '../models/bookingQueries.js';
import { useAdminSession } from '../../../auth/adminSessionContext.js';
import useAvailability, { validScheduleDate } from '../../availability/viewmodels/useAvailability.js';
import useBookingExport from './useBookingExport.js';
import useBookingResource from './useBookingResource.js';

export default function useBookingManagement(view, visited) {
  const { session } = useAdminSession();
  const { api, calendarCache } = useMemo(() => ({
    api: createAdminBookingApi(session.request), calendarCache: new Map(),
  }), [session]);
  const [today, setToday] = useState(() => dateKey(Date.now()));
  const [filters, setFilters] = useState(defaultFilters);
  const [sort, setSort] = useState(defaultSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useSearchParams();
  const bookingId = search.get('bookingId');
  const selectedId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(bookingId ?? '') ? bookingId : null;
  function selectBooking(id) {
    const next = new URLSearchParams(search);
    if (view !== 'list') next.set('view', view);
    if (id) next.set('bookingId', id);
    else next.delete('bookingId');
    setSearch(next, { replace: true, preventScrollReset: true });
  }
  const initialDate = search.get('date');
  const initialPod = search.get('podId') ?? search.get('pod');
  const [calendarDate, setCalendarDate] = useState(() => validScheduleDate(initialDate) ? initialDate : today);
  const [calendarView, setCalendarView] = useState('day');
  const [selectedPodId, setPodId] = useState(initialPod);

  useEffect(() => {
    const update = () => setToday(dateKey(Date.now()));
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, []);

  const query = reservationQuery(filters, sort, page, pageSize, Date.parse(today + 'T00:00:00Z'));
  const summary = useBookingResource(api.summary, {});
  const reservations = useBookingResource(api.reservations, visited.includes('list') ? query.params ?? null : null, 250);
  const agendaVisited = visited.includes('agenda');
  const scheduleVisited = visited.includes('schedule');
  const pods = useBookingResource(api.pods, agendaVisited || scheduleVisited ? {} : null);
  const podId = pods.data?.find(pod => pod.id === selectedPodId)?.id ?? pods.data?.[0]?.id;
  const calendar = useBookingResource(api.calendar, agendaVisited && podId
    ? { podId, date: calendarView === 'week' ? startOfWeek(calendarDate) : calendarDate, view: calendarView } : null,
    0, { cache: calendarCache });
  const schedule = useAvailability({ api, pods, visited: scheduleVisited, initialDate, initialPod, calendarCache });
  const detailId = selectedId ?? (view === 'schedule' ? schedule.booking?.id : null);
  const details = useBookingResource(api.details, detailId ? { id: detailId } : null);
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
  function applyFilters(values) {
    setFilters(previous => ({ ...previous, ...values }));
    setPage(1);
  }

  function updateSort(field) {
    setSort(previous => ({ field, direction: previous.field === field && previous.direction === 'desc' ? 'asc' : 'desc' }));
    setPage(1);
  }

  return {
    summary, reservations, details, pods, podId, setPodId, calendar, calendarDays: calendarDays(calendar.data), schedule,
    filters, dateError: query.error, updateFilter, applyFilters, resetFilters: () => { setFilters(defaultFilters); setPage(1); },
    sort, updateSort, filteredCount: filteredTotal, pagination, pageSize, setPage,
    changePageSize: value => { setPageSize(value); setPage(1); },
    selectedId, selectBooking, bookingExport, calendarDate, calendarView, setCalendarView,
    navigateCalendar: direction => setCalendarDate(previous => addDays(previous, direction * (calendarView === 'week' ? 7 : 1))),
    selectCalendarDate: date => { if (isDateKey(date)) setCalendarDate(date); },
    goToToday: () => setCalendarDate(dateKey(Date.now())),
  };
}
