import { useState } from 'react';
import { addDays, dateKey, isDateKey, startOfWeek } from '../../booking-management/models/bookingDates.js';
import useBookingResource from '../../booking-management/viewmodels/useBookingResource.js';

export const earliestDate = '0100-01-01';
export const latestDate = '9999-12-30';
const firstWeek = addDays(startOfWeek(earliestDate), 7);
const lastWeek = addDays(startOfWeek('9999-12-31'), -7);

export function validScheduleDate(value) {
  return isDateKey(value) && value >= earliestDate && value <= latestDate;
}

export default function useAvailability({ api, pods, visited, initialDate, initialPod, calendarCache }) {
  const [date, setDate] = useState(() => {
    if (!validScheduleDate(initialDate)) return dateKey(Date.now());
    return initialDate < firstWeek ? firstWeek : initialDate > addDays(lastWeek, 6) ? addDays(lastWeek, 6) : initialDate;
  });
  const [view, setView] = useState('week');
  const [selectedPod, setSelectedPod] = useState(initialPod);
  const [bookingId, selectBooking] = useState(null);
  const podId = pods.data?.find(pod => pod.id === selectedPod)?.id ?? pods.data?.[0]?.id;
  const week = view === 'week';
  const requestDate = week ? startOfWeek(date) : date;
  const minDate = week ? firstWeek : earliestDate;
  const maxDate = week ? addDays(lastWeek, 6) : latestDate;
  const calendar = useBookingResource(api.calendar, visited && podId ? { podId, date: requestDate, view } : null,
    0, { retainOnRefresh: true, cache: calendarCache });
  const days = calendar.data?.days ?? [];
  const day = days.find(entry => entry.date === date);
  const booking = bookingId ? days.flatMap(entry => entry.events).find(event => event.id === bookingId) : null;

  function selectDate(next) {
    if (!validScheduleDate(next) || next < minDate || next > maxDate) return;
    selectBooking(null);
    setDate(next);
  }

  function selectView(next, selected = date) {
    selectBooking(null);
    setView(next);
    if (next === 'week' && selected < firstWeek) setDate(firstWeek);
    else if (next === 'week' && startOfWeek(selected) > lastWeek) setDate(addDays(lastWeek, 6));
    else setDate(selected);
  }

  return {
    date, view, pods, podId, calendar, days, day, booking, selectBooking, selectDate, selectView,
    minDate, maxDate,
    canGoBack: requestDate > (week ? firstWeek : earliestDate),
    canGoForward: requestDate < (week ? lastWeek : latestDate),
    selectPod: id => { selectBooking(null); setSelectedPod(id); },
    navigate: direction => selectDate(addDays(date, direction * (week ? 7 : 1))),
    today: () => selectDate(dateKey(Date.now())),
  };
}
