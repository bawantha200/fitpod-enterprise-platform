import { useState } from 'react';
import { CalendarDays, CalendarClock, CalendarCheck, CircleCheck, CircleX, Clock, Layers, User, Users, TimerOff, ChevronDown, Check } from 'lucide-react';
import { DATE_MODES, DATE_OPTIONS, DEFAULT_HISTORY_FILTERS, STATUS_OPTIONS, TYPE_OPTIONS, validDateRange } from '../models/bookingHistory';
import BookingDialog from './BookingDialog';

const groups = {
  type: ['Booking type', TYPE_OPTIONS],
  status: ['Booking status', STATUS_OPTIONS],
  period: ['Date filter', DATE_OPTIONS],
};

const icons = { all: Layers, SOLO: User, SHARED: Users, upcoming: CalendarClock, CONFIRMED: CalendarCheck,
  COMPLETED: CircleCheck, CANCELLED: CircleX, PENDING: Clock, EXPIRED: TimerOff };

const display = (options, key) => options.find(([value]) => value === key)?.[1];

export default function BookingFilters({ filters, setFilters }) {
  const [menu, setMenu] = useState('');
  const [draft, setDraft] = useState(filters);
  const [title, options] = groups[menu] || [];
  const close = () => setMenu('');
  function open(key) {
    setDraft(filters);
    setMenu(key);
  }
  function choose(value) {
    if (menu === 'period') setDraft({ ...draft, period: value });
    else {
      setFilters({ ...filters, [menu]: value });
      close();
    }
  }
  const custom = draft.period === 'custom';
  const invalid = custom && !validDateRange(draft.from, draft.to);
  return <div className="bk-filters">
    {['type','status'].map(key => <button key={key} aria-label={groups[key][0]} aria-haspopup="dialog"
      onClick={() => open(key)}><span><small>{groups[key][0]}</small>{display(groups[key][1], filters[key])}</span><ChevronDown /></button>)}
    <div>
      <button onClick={() => open('period')} aria-haspopup="dialog" aria-label="Date filter">
        <CalendarDays className="lime" /><span>{filters.period === 'custom' ? filters.from + ' – ' + filters.to : display(DATE_OPTIONS, filters.period)}
          <small>{display(DATE_MODES, filters.mode)}</small>
        </span><ChevronDown />
      </button>
      <button className="lime" onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)}>Reset</button>
    </div>
    {menu && <BookingDialog title={title} close={close}>
      <h2>{title}</h2>
      {menu === 'status' && <p>Confirmed uses the saved status. Upcoming includes future paid sessions. Completed includes paid sessions that have ended.</p>}
      {menu === 'period' && <div className="bk-modes">{DATE_MODES.map(([key, text]) =>
        <button key={key} aria-pressed={draft.mode === key} onClick={() => setDraft({ ...draft, mode: key })}>{text}</button>)}</div>}
      {options.map(([value, text]) => {
        const Icon = icons[value] || CalendarDays;
        return <button className="bk-choice" key={value} aria-pressed={draft[menu] === value}
        onClick={() => choose(value)}><Icon data-status={value.toUpperCase()} size={16} />{text}
          {draft[menu] === value && <Check className="ml-auto" size={16} />}</button>;
      })}
      {menu === 'period' && custom && <>
        {['from','to'].map(key => <label key={key}>{key === 'from' ? 'From' : 'To'}
          <input type="date" value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>)}
        {invalid && <p>Choose a start date and an end date on or after it.</p>}
      </>}
      <div className="bk-modes">
        <button onClick={close}>Cancel</button>
        {menu === 'period' && <button className="bk-primary" disabled={invalid} onClick={() => { setFilters(draft); close(); }}>Apply</button>}
      </div>
    </BookingDialog>}
  </div>;
}
