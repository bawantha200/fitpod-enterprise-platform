import { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';

export default function BookingDatePicker({ date, onSelect, className }) {
  const input = useRef(null);
  const [fallback, setFallback] = useState(false);
  return <div className="relative">
    <button type="button" aria-label="Choose agenda date" title="Choose agenda date" className={className}
      onClick={() => {
        try { input.current.showPicker(); }
        catch {
          setFallback(true);
          requestAnimationFrame(() => input.current?.focus());
        }
      }}><CalendarDays aria-hidden="true" size={16} /></button>
    <input ref={input} type="date" value={date} aria-label="Selected agenda date" aria-hidden={!fallback}
      tabIndex={fallback ? 0 : -1} onBlur={() => setFallback(false)} onChange={event => onSelect(event.target.value)}
      className={`absolute left-0 top-0 h-10 [color-scheme:dark] ${fallback ? 'z-10 w-40 rounded-lg border border-adm-line bg-adm-chip px-2' : 'pointer-events-none w-full opacity-0'}`} />
  </div>;
}
