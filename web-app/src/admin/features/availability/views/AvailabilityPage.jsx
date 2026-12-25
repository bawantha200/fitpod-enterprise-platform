import { useRef, useState } from 'react';
import { Calendar, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Dumbbell, RefreshCw, Users } from 'lucide-react';
import StatCard from '../../../components/StatCard';
import BookingNotice from '../../booking-management/views/components/BookingNotice';
import { addDays, formatDay, formatSessionTimes, formatTimestamp, MINUTE, startOfWeek, timestamp } from '../../booking-management/models/bookingDates.js';
import ScheduleBookingDrawer from './ScheduleBookingDrawer';
import WeeklyTimetable from './WeeklyTimetable';
import { historicalScheduleNote, states } from './timetableStates.js';

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime';
const control = 'h-11 rounded-lg border border-adm-line bg-adm-chip px-3 text-sm disabled:opacity-45 ' + focus;

function CalendarDatePicker({ schedule }) {
  const input = useRef(null);
  const [fallback, setFallback] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-label="Choose date" title="Choose date"
        className={control + ' grid size-11 place-items-center px-0'}
        onClick={() => {
          try { input.current.showPicker(); }
          catch {
            setFallback(true);
            requestAnimationFrame(() => input.current?.focus());
          }
        }}>
        <CalendarDays aria-hidden="true" size={16} />
      </button>
      <input type="date" ref={input} aria-label="Selected date" value={schedule.date}
        min={schedule.minDate} max={schedule.maxDate}
        onBlur={() => setFallback(false)}
        onChange={event => schedule.selectDate(event.target.value)}
        className={'absolute left-0 top-0 h-11 [color-scheme:dark] ' +
          (fallback ? control + ' z-10 w-40' : 'pointer-events-none w-full opacity-0')}
        tabIndex={fallback ? 0 : -1}
        aria-hidden={!fallback} />
    </div>
  );
}

function duration(minutes) {
  if (minutes == null) return 'Unavailable';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours} h${remainder ? ` ${remainder} min` : ''}` : `${minutes} min`;
}

export function Timetable({ day, pod, onSelect }) {
  const events = new Map(day.events.map(event => [event.id, event]));
  const { periods } = day.timetable;
  if (!periods.length) return <p className="text-sm text-adm-muted">No schedule periods for this date.</p>;
  return (
    <ol aria-label="Daily timetable" className="space-y-1.5">
      {periods.map(({ kind, startTime, endTime, bookingId }, index) => {
        const event = events.get(bookingId);
        const [label, color] = states[kind];
        if (kind === 'unknown') return (
          <li key={kind} title={historicalScheduleNote} className={`rounded-lg border px-3 py-2 text-sm ${color}`}>
            {label}
          </li>
        );
        const minutes = (Date.parse(endTime) - Date.parse(startTime)) / MINUTE;
        const content = <>
          <span className="font-semibold tabular-nums">
            {formatSessionTimes(event?.sessionStart ?? startTime, event?.sessionEnd ?? endTime)}
          </span>
          <span className="inline-flex flex-wrap items-center gap-x-2">
            {event?.bookingType === 'SHARED' && <Users aria-label="Group" size={16} />}
            {kind === 'blocked' && pod.status === 'MAINTENANCE' ? 'Maintenance' : label}
            {event?.customerName && <span className="text-white">{event.customerName}</span>}
          </span>
        </>;
        const className = `flex w-full flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border px-3 py-2 text-left text-sm ${color}${kind === 'cancelled' ? ' border-dashed' : ''}`;
        const style = { minHeight: Math.min(132, 32 + minutes * 0.65) };
        return (
          <li key={`${kind}-${startTime}-${index}`}>
            {event ? <button type="button" aria-haspopup="dialog" aria-controls="schedule-booking"
              onClick={() => onSelect(event.id)} style={style}
              className={className + ' hover:border-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime'}>
              {content}
            </button> : <div className={className} style={style}>{content}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export default function AvailabilityPage({ schedule, active, details, fullBookingLink, fullDrawerOpen }) {
  const { calendar, day, days, pods, view } = schedule;
  const week = view === 'week';
  const monday = week ? startOfWeek(schedule.date) : null;
  const dateRange = week ? `${formatDay(monday)} – ${formatDay(addDays(monday, 6))}` : formatDay(schedule.date);
  const summary = day?.timetable;
  const cards = [
    ['Confirmed bookings', summary?.confirmedCount],
    ['Active reservation holds', summary?.activeHoldCount],
    ['Total available time', summary && duration(summary.availableMinutes)],
    ['Scheduled cleaning', summary && duration(summary.scheduledCleaningMinutes)],
    ['Configured booking buffer', summary && duration(summary.configuredBufferMinutes)],
  ];

  return (
    <>
      <section aria-label="Selected day summary">
        {week && <h3 className="mb-2 text-sm font-semibold text-adm-muted">{formatDay(schedule.date)} summary</h3>}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          {cards.map(([label, value]) => <StatCard key={label} label={label} value={value ?? '—'} />)}
        </div>
      </section>
      <section aria-labelledby="schedule-timetable" className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          {!!pods.data?.length && <label className="flex min-w-0 items-center gap-2 text-xs text-adm-muted">
            <span className="inline-flex items-center gap-1.5"><Dumbbell aria-hidden="true" size={16} /> Pod</span>
            <select className={control + ' min-w-0 max-w-full truncate text-white'} value={schedule.podId}
              onChange={event => schedule.selectPod(event.target.value)}>
              {pods.data.map(pod => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
            </select>
          </label>}
          <div role="group" aria-label="Calendar view" className="inline-flex h-11 items-stretch rounded-lg border border-adm-line bg-adm-chip p-0.5">
            {[[ 'day', 'Day', Calendar ], [ 'week', 'Week', CalendarDays ]].map(([option, label, Icon]) => (
              <button key={option} type="button" aria-pressed={view === option}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 text-sm font-semibold ${focus} ${view === option ? 'bg-adm-lime/15 text-adm-lime' : 'text-adm-muted hover:text-white'}`}
                onClick={() => schedule.selectView(option)}><Icon aria-hidden="true" size={16} />{label}</button>
            ))}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div role="group" aria-label={week ? 'Week navigation' : 'Day navigation'}
              className="inline-flex h-11 max-w-full items-stretch rounded-lg border border-adm-line bg-adm-chip">
              <button type="button" className={`grid w-10 shrink-0 place-items-center rounded-l-lg border-r border-adm-line hover:text-adm-lime disabled:opacity-45 ${focus}`}
                aria-label={week ? 'Previous week' : 'Previous day'} disabled={!schedule.canGoBack}
                onClick={() => schedule.navigate(-1)}><ChevronLeft aria-hidden="true" size={16} /></button>
              <span id="schedule-timetable" aria-live="polite" className="self-center px-2.5 text-center text-xs font-semibold tabular-nums sm:text-sm">
                {dateRange}
              </span>
              <button type="button" className={`grid w-10 shrink-0 place-items-center rounded-r-lg border-l border-adm-line hover:text-adm-lime disabled:opacity-45 ${focus}`}
                aria-label={week ? 'Next week' : 'Next day'} disabled={!schedule.canGoForward}
                onClick={() => schedule.navigate(1)}><ChevronRight aria-hidden="true" size={16} /></button>
            </div>
            <CalendarDatePicker schedule={schedule} />
            <button type="button" className={control + ' inline-flex items-center gap-1.5'} onClick={schedule.today}>
              <CalendarCheck aria-hidden="true" size={16} /> Today
            </button>
          </div>
          <button type="button" className={control + ' ml-auto inline-flex items-center gap-2 text-adm-lime'}
            disabled={!schedule.podId || calendar.status === 'loading'} onClick={calendar.retry}>
            <RefreshCw aria-hidden="true" size={16} /> Refresh
          </button>
        </div>
        {calendar.data?.asOf && <p className="mb-3 text-right text-xs text-adm-muted">
          Last updated {formatTimestamp(Math.floor(timestamp(calendar.data.asOf) / 1000) * 1000)}
        </p>}
        <BookingNotice resource={pods} label="pods" />
        <BookingNotice resource={calendar} label="schedule" />
        {pods.status === 'ready' && !pods.data.length && <p className="text-sm text-adm-muted">No pods are available.</p>}
        {calendar.status === 'ready' && !(week ? days.length : summary) && <p className="text-sm text-adm-muted">No schedule data for this {view === 'week' ? 'week' : 'date'}.</p>}
        {week && !!days.length && <WeeklyTimetable days={days} date={schedule.date} pod={calendar.data.pod} active={active}
          onOpenDay={date => schedule.selectView('day', date)} onSelect={schedule.selectBooking} />}
        {!week && summary && <>
          {day.scheduleException?.reason && <p className="mb-3 text-sm text-adm-muted">{day.scheduleException.reason}</p>}
          <Timetable day={day} pod={calendar.data.pod} onSelect={schedule.selectBooking} />
        </>}
      </section>
      {active && !fullDrawerOpen && schedule.booking && <ScheduleBookingDrawer booking={schedule.booking} details={details}
        fullBookingLink={fullBookingLink(schedule.booking.id)}
        onClose={() => schedule.selectBooking(null)} />}
    </>
  );
}
