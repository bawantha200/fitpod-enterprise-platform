import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

export default function PhoneDate({ date, setDate, today, lastDate, inline = false }) {
  const [month, setMonth] = useState(null);
  if (!today) return null;
  const value = new Date((date || today) + 'T12:00');
  const first = month ?? new Date(value.getFullYear(), value.getMonth(), 1);
  const year = first.getFullYear();
  const index = first.getMonth();
  const count = new Date(year, index + 1, 0).getDate();
  return <>
    {!inline && <button className="phone-date" aria-expanded={Boolean(month)} onClick={() => setMonth(month ? null : first)}>
      Date
      <span>{date ? value.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Choose date'}
        <CalendarDays size={16} /></span>
    </button>}
    {(inline || month) && <div className="phone-calendar">
      <div>
        <button aria-label="Previous month" onClick={() => setMonth(new Date(year, index - 1, 1))}><ChevronLeft /></button>
        <strong aria-live="polite">{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</strong>
        <button aria-label="Next month" onClick={() => setMonth(new Date(year, index + 1, 1))}><ChevronRight /></button>
      </div>
      {['SUN','MON','TUE','WED','THU','FRI','SAT'].map(day => <span key={day}>{day}</span>)}
      {Array.from({ length: count }, (_, i) => {
        const day = new Date(year, index, i + 1).toLocaleDateString('sv-SE');
        return <button key={day} style={i ? undefined : { gridColumnStart: first.getDay() + 1 }}
          aria-label={day} aria-current={day === today ? 'date' : undefined} aria-pressed={date === day}
          disabled={day < today || Boolean(lastDate && day > lastDate)} onClick={() => { setDate(day); setMonth(null); }}><span>{i + 1}</span></button>;
      })}
    </div>}
  </>;
}
