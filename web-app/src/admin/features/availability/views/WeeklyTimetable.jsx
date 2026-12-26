import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { dateKey, formatDay, formatSessionTimes, formatTime, localTimestamp, MINUTE } from '../../booking-management/models/bookingDates.js';
import { historicalScheduleNote, states } from './timetableStates.js';
import './weeklyTimetable.css';

const hourHeight = 64;
const hours = Array.from({ length: 24 }, (_, hour) => hour);
const background = new Set(['available', 'closed', 'past', 'unavailable', 'unknown']);

function position(time, midnight) {
  return (time - midnight) / (60 * MINUTE) * hourHeight;
}

function dayBlocks(day) {
  const midnight = localTimestamp(day.date);
  const events = new Map(day.events.map(event => [event.id, event]));
  const laneEnds = [];
  const blocks = (day.timetable?.periods ?? []).map(period => {
    const start = Date.parse(period.startTime);
    const end = Date.parse(period.endTime);
    const fill = background.has(period.kind);
    let lane;
    if (!fill) {
      lane = laneEnds.findIndex(previousEnd => previousEnd <= start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = end;
    }
    return { ...period, event: events.get(period.bookingId), fill, lane,
      top: position(start, midnight), height: position(end, start) };
  });
  const width = 100 / Math.max(1, laneEnds.length);
  return blocks.map(block => ({
    ...block, style: { top: block.top, height: block.height,
      left: block.fill ? 0 : `calc(${block.lane * width}% + 2px)`,
      width: block.fill ? '100%' : `calc(${width}% - 4px)` },
  }));
}

function WeekBlock({ block, pod, onSelect }) {
  const { kind, event, startTime, endTime, fill, style } = block;
  const [state, color] = states[kind];
  const label = kind === 'blocked' && pod.status === 'MAINTENANCE' ? 'Maintenance' : state;
  const times = formatSessionTimes(event?.sessionStart ?? startTime, event?.sessionEnd ?? endTime);
  const description = [label, times, event?.customerName].filter(Boolean).join(' · ');
  const className = `week-block ${fill ? 'week-block--background' : 'week-block--event'} ${color}`;
  if (kind === 'unknown') return (
    <div className={className} data-kind={kind} style={style} title={historicalScheduleNote} />
  );
  const content = <>
    <span className="flex items-center gap-1 truncate font-semibold">
      {event?.bookingType === 'SHARED' && <Users aria-hidden="true" className="shrink-0" size={12} />}
      <span className="truncate">{label}</span>
    </span>
    <span className="block truncate tabular-nums">{times}</span>
    {event?.customerName && <span className="block truncate text-white">{event.customerName}</span>}
  </>;
  return event
    ? <button type="button" className={className} data-kind={kind} style={style} title={description} aria-label={description}
      aria-haspopup="dialog" aria-controls="schedule-booking" onClick={() => onSelect(event.id)}>{content}</button>
    : <div className={className} data-kind={kind} style={style} title={description}>{content}</div>;
}

export default function WeeklyTimetable({ days, date, pod, active, onOpenDay, onSelect }) {
  const scroll = useRef(null);
  const positionedWeek = useRef(null);
  const [now, setNow] = useState(Date.now);
  const today = dateKey(now);
  const firstDate = days[0].date;
  const columns = days.map(day => ({ day, blocks: dayBlocks(day) }));
  const firstActivity = Math.min(...columns.flatMap(({ blocks }) =>
    blocks.filter(block => !['closed', 'unknown'].includes(block.kind)).map(block => block.top)));
  const initialHour = Number.isFinite(firstActivity) ? Math.max(0, Math.floor(firstActivity / hourHeight) - 1) : 0;

  useLayoutEffect(() => {
    if (!active || positionedWeek.current === firstDate) return;
    positionedWeek.current = firstDate;
    const viewport = scroll.current;
    const currentDay = viewport.querySelector('[data-today]');
    if (!currentDay) {
      viewport.scrollTop = initialHour * hourHeight;
      return;
    }
    const currentTime = currentDay.querySelector('.week-now');
    const axis = viewport.querySelector('.week-corner').getBoundingClientRect();
    const column = currentDay.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    viewport.scrollTop = currentTime.offsetTop - 1.5 * hourHeight;
    viewport.scrollLeft = column.left - bounds.left - axis.width - (viewport.clientWidth - axis.width - column.width) / 2;
  }, [active, firstDate, initialHour, today]);

  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15_000);
    window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [active]);

  return (
    <div ref={scroll} className="week-scroll portal-scrollbar" role="region" aria-label="Weekly timetable" tabIndex={0}>
      <div className="week-grid" style={{ '--week-hour-height': `${hourHeight}px` }}>
        <div className="week-heading week-axis week-corner">Time</div>
        {columns.map(({ day, blocks }) => {
          const historical = blocks.some(block => block.kind === 'unknown');
          return (
            <div className="week-heading" key={day.date}>
              <button type="button" aria-current={day.date === today ? 'date' : undefined}
                aria-label={`Open ${formatDay(day.date)} daily view`}
                aria-description={historical ? historicalScheduleNote : undefined}
                className={`week-day-button ${day.date === today ? 'bg-adm-lime/10 text-adm-lime' : day.date === date ? 'text-adm-lime' : ''}`}
                title={historical ? historicalScheduleNote : day.scheduleException?.reason} onClick={() => onOpenDay(day.date)}>
                {formatDay(day.date)}
                {historical && <span className="block text-xs font-normal text-adm-muted">{states.unknown[0]}</span>}
              </button>
            </div>
          );
        })}
        <div className="week-axis week-hours" aria-hidden="true">
          {hours.map(hour => <div key={hour}><span>{String(hour).padStart(2, '0')}:00</span></div>)}
        </div>
        {columns.map(({ day, blocks }, index) => (
          <div key={day.date} className="week-column" data-today={day.date === today || undefined}
            style={{ height: 24 * hourHeight, gridColumn: index + 2 }}>
            {blocks.map((block, index) => <WeekBlock key={`${block.kind}-${block.startTime}-${index}`}
              block={block} pod={pod} onSelect={onSelect} />)}
            {day.date === today && <div role="img" aria-label={`Current time ${formatTime(now)}`} className="week-now"
              style={{ top: position(now, localTimestamp(today)) }} />}
          </div>
        ))}
        <div className="week-grid-lines" aria-hidden="true">
          {hours.map(hour => <div key={hour} />)}
        </div>
      </div>
    </div>
  );
}
