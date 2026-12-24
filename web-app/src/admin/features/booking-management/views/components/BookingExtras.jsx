import { Calendar, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Dumbbell } from 'lucide-react';
import { changeoverSummary } from '../../models/changeoverSummary.js';
import { calendarStatuses } from '../../models/bookingCalendar.js';
import { addDays, formatDay, formatSessionTimes, formatTime, startOfWeek } from '../../models/bookingDates.js';
import BookingNotice from './BookingNotice';
import BookingDatePicker from './BookingDatePicker';

function regularLabel(value) {
  return typeof value === 'string' && value ? value.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase()) : null;
}

const calendarButton = 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-adm-line bg-adm-chip px-2.5 text-xs font-semibold hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime sm:min-h-9 sm:min-w-0';
const displayStatuses = {
  ...calendarStatuses,
  cleaning: { ...calendarStatuses.cleaning, label: 'Scheduled cleaning' },
  buffer: { ...calendarStatuses.cleaning, label: 'Changeover buffer' },
  pending: { ...calendarStatuses.unavailable, label: 'Pending reservation' },
  unavailable: { ...calendarStatuses.unavailable, label: 'Unavailable interval' },
};

function ScheduleInterval({ interval, selectedId, onSelect }) {
  const { booking, kind, label, start, end } = interval;
  const status = displayStatuses[kind];
  const contents = (
    <>
      <span className="block text-xs font-semibold tabular-nums">{formatSessionTimes(start, end)}</span>
      <span className="mt-0.5 block text-xs">{label ? status.label + ' · ' + label : status.label}</span>
      {booking && <span className="mt-1 block break-words text-xs font-semibold text-white">{booking.id} · {booking.customerName || 'Unavailable'}</span>}
      {booking?.blocksAvailability === false && <span className="mt-1 block text-xs text-adm-muted">Does not block slots</span>}
    </>
  );
  const className = 'block w-full rounded-lg border px-2.5 py-1.5 text-left ' + status.color;
  if (!booking) return <div className={className}>{contents}</div>;
  return (
    <button
      type="button"
      className={className + ' hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime ' + (selectedId === booking.id ? 'ring-1 ring-adm-lime' : '')}
      onClick={() => onSelect(booking.id)}
      aria-haspopup="dialog"
      aria-controls="booking-details"
      aria-pressed={selectedId === booking.id}
    >
      {contents}
    </button>
  );
}

function CalendarDay({ day, selectedId, onSelect }) {
  const hours = day.operatingHours.map(({ openTime, closeTime }) => `${openTime.slice(0, 5)}–${closeTime.slice(0, 5)}`).join(', ');
  return (
    <>
      <p className="mb-2 text-xs text-adm-muted">{hours ? `Open ${hours}` : 'Closed'}</p>
      {day.scheduleException?.reason && <p className="mb-2 break-words text-xs text-adm-muted">{day.scheduleException.reason}</p>}
      {!day.operationallyAvailable && <p className="mb-2 text-xs text-adm-orange">Pod currently unavailable.</p>}
      {day.intervals.length > 0 && <ol aria-label={day.label + ' schedule'} className="space-y-1.5">
        {day.intervals.map(interval => <li key={interval.id}><ScheduleInterval interval={interval} selectedId={selectedId} onSelect={onSelect} /></li>)}
      </ol>}
      {day.slots.length ? <details className="mt-2 rounded-lg border border-adm-line bg-adm-chip px-2.5 py-2">
        <summary className="cursor-pointer text-xs font-semibold text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime">
          Available slots ({day.slots.length} start times)
        </summary>
        <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs text-adm-muted">
          {day.slots.map(slot => <li key={slot.id} className="border-b border-adm-line pb-1">
            <strong className="text-white">{formatTime(slot.start)}</strong>{' · '}
            {slot.durations.map(({ minutes, end }) => `${minutes} min (to ${formatTime(end)})`).join(', ')}
          </li>)}
        </ul>
      </details> : <p className="mt-2 text-xs text-adm-muted">No available slots.</p>}
    </>
  );
}

export function CalendarOverview({
  days, date, view, resource, pods, podId, onPodChange, selectedId, onChangeView, onNavigate,
  onDateSelect, onToday, onSelectBooking,
}) {
  const week = view === 'week';
  const count = new Set(days.flatMap(day => day.events.map(event => event.id))).size;
  const settings = resource.data?.settings;
  const monday = startOfWeek(date);
  const range = week ? formatDay(monday) + ' – ' + formatDay(addDays(monday, 6)) : formatDay(date);
  return (
    <section aria-labelledby="booking-calendar-title" className="min-w-0 space-y-3 rounded-xl border border-adm-line bg-adm-card p-4">
      <h3 id="booking-calendar-title" tabIndex={-1} className="font-semibold">Calendar Overview</h3>
      <BookingNotice resource={pods} label="pods" />
      {pods.status === 'ready' && !pods.data.length && <p className="text-sm text-adm-muted">No pods are available.</p>}
      <div className="flex flex-wrap items-center gap-3">
        {!!pods.data?.length && <label className="inline-flex min-w-0 items-center gap-2 text-xs text-adm-muted">
          <Dumbbell aria-hidden="true" size={16} /> Pod
          <select value={podId} onChange={event => onPodChange(event.target.value)}
            className={calendarButton + ' min-w-0 text-white'}>
            {pods.data.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
          </select>
        </label>}
        <div role="group" aria-label="Agenda calendar view" className="inline-flex h-11 rounded-lg border border-adm-line bg-adm-chip p-0.5">
          {[[ 'day', 'Day', Calendar ], [ 'week', 'Week', CalendarDays ]].map(([option, label, Icon]) => (
            <button key={option} type="button" aria-pressed={view === option} onClick={() => onChangeView(option)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-adm-lime ${view === option ? 'bg-adm-lime/15 text-adm-lime' : 'text-adm-muted'}`}>
              <Icon aria-hidden="true" size={16} />{label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-11 max-w-full items-stretch rounded-lg border border-adm-line bg-adm-chip">
            <button type="button" aria-label={week ? 'Previous week' : 'Previous day'} onClick={() => onNavigate(-1)}
              className="grid w-9 shrink-0 place-items-center rounded-l-lg border-r border-adm-line hover:text-adm-lime focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime"><ChevronLeft aria-hidden="true" size={16} /></button>
            <span aria-live="polite" className="self-center px-2.5 text-center text-xs font-semibold sm:text-sm">{range}</span>
            <button type="button" aria-label={week ? 'Next week' : 'Next day'} onClick={() => onNavigate(1)}
              className="grid w-9 shrink-0 place-items-center rounded-r-lg border-l border-adm-line hover:text-adm-lime focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime"><ChevronRight aria-hidden="true" size={16} /></button>
          </div>
          <BookingDatePicker date={date} onSelect={onDateSelect} className={calendarButton} />
          <button type="button" onClick={onToday} className={calendarButton}><CalendarCheck aria-hidden="true" size={16} /> Today</button>
        </div>
      </div>
      <BookingNotice resource={resource} label="calendar" />
      {resource.status === 'ready' && <>
        <p className="text-xs text-adm-muted">{count} scheduled {count === 1 ? 'booking' : 'bookings'} · Colombo time
          {settings && ` · Pod ${regularLabel(resource.data.pod?.status) ?? 'unavailable'} · ${changeoverSummary(resource.data, week)} · ${settings.holdDurationMinutes} min holds`}
        </p>
        <div aria-label={week ? 'Week agenda' : 'Day agenda'} role="region" className="space-y-3">
          {days.map(day => <section key={day.date} className="min-w-0 rounded-lg border border-adm-line p-3">
            <h4 className={'mb-1 text-sm font-semibold ' + (day.date === date ? 'text-adm-lime' : '')}>{day.label}</h4>
            <CalendarDay day={day} selectedId={selectedId} onSelect={onSelectBooking} />
          </section>)}
        </div>
      </>}
    </section>
  );
}
