import { useState } from 'react';
import { CalendarDays, Check, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react';
import Dialog from '../../../../../shared/components/Dialog';
import { days, labels, policies, formatValue, nextDay } from '../../models/bookingRules';
import StatusPill from '../../../../components/StatusPill';

const weekdays = [1, 2, 3, 4, 5, 6, 0];
const descriptions = {
  soloHoldMinutes: 'How long a solo reservation keeps its slot while the customer completes payment.',
  groupSharedDeadlineMinutes: 'The shared deadline for the group to respond to invitations and complete its booking.',
  paidCancellationWindowMinutes: 'How long a customer can cancel after a paid booking is confirmed.',
  maxAdvanceBookingDays: 'How far ahead a customer can book a workout.',
  availabilityIntervalMinutes: 'Spacing between offered workout start times.',
  changeoverDurationMinutes: 'Time reserved for cleaning immediately after a workout.',
};
const optionLabels = {
  soloHoldMinutes: 'Solo booking hold',
  groupSharedDeadlineMinutes: 'Group invitation deadline',
  paidCancellationWindowMinutes: 'Customer cancellation window',
  availabilityIntervalMinutes: 'Booking interval',
  changeoverDurationMinutes: 'Post-booking cleaning buffer',
};

function Problem({ text }) {
  return text ? <p role="alert" className="issue">{text}</p> : null;
}

function Option({ vm, name }) {
  const { supported, qualified } = vm.root.options[name];
  return <label className="setting-row">
    <span><strong>{optionLabels[name] ?? labels[name]}</strong><small>{descriptions[name]}</small></span>
    <select aria-label={optionLabels[name] ?? labels[name]} value={String(vm.draft[name])}
      onChange={e => vm.edit(d => { d[name] = e.target.value === 'null' ? null : Number(e.target.value); })}>
      {supported.map(value => <option key={String(value)} disabled={!qualified.includes(value)} value={String(value)}>
        {formatValue(name, value)}{!qualified.includes(value) ? ' · Not qualified' : ''}
      </option>)}
    </select>
  </label>;
}

function Period({ pair, onChange }) {
  return <div className="period">
    <label>Start<input type="time" required value={pair[0]} onChange={e => onChange([e.target.value, pair[1]])} /></label>
    <label>End{pair[1] === '24:00' ? <input value="24:00" readOnly /> :
      <input type="time" required value={pair[1]} onChange={e => onChange([pair[0], e.target.value])} />}</label>
    <label className="check"><input type="checkbox" checked={pair[1] === '24:00'}
      onChange={e => onChange([pair[0], e.target.checked ? '24:00' : ''])} />End at midnight</label>
  </div>;
}

function General({ vm }) {
  return <>
    <div className="rule-panel settings-rows">{policies.map(name => <Option key={name} vm={vm} name={name} />)}</div>
    <section className="rule-panel">
      <h3>Reservation lifecycle</h3>
      <div className="lifecycle">
        <div><span className="lifecycle-hold">Reservation hold</span><small>Pending payment</small></div>
        <ChevronRight aria-hidden="true" size={16} />
        <div><span className="lifecycle-workout">Confirmed workout</span><small>Session time</small></div>
        <ChevronRight aria-hidden="true" size={16} />
        <div><span className="lifecycle-cleaning">Cleaning buffer</span><small>After the workout</small></div>
      </div>
      <small>The hold expires independently. Workout occupancy covers the session and its post-booking buffer.</small>
    </section>
  </>;
}

function Durations({ vm }) {
  const { supported, qualified } = vm.root.options.durationMinutes;
  const entries = Object.entries(vm.draft.durations);
  const active = entries.filter(([, duration]) => duration.active).length;
  return <>
    <div className="rule-panel settings-rows"><Option vm={vm} name="availabilityIntervalMinutes" /></div>
    <section className="rule-panel">
      <div className="panel-heading"><div><h3>Session lengths</h3><small>Choose which durations customers can book.</small></div>
        <StatusPill tone="lime">{active} active</StatusPill></div>
      <div className="duration-grid">{supported.map(minutes => {
        const [id, duration] = entries.find(([, item]) => item.minutes === minutes) ?? [];
        const allowed = qualified.includes(minutes);
        return <div className="duration-tile" key={minutes} data-selected={Boolean(duration?.active)}>
          <button type="button" disabled={!allowed || (duration?.active && active === 1)}
            aria-pressed={Boolean(duration?.active)} aria-label={minutes + ' minute duration'}
            title={duration?.active && active === 1 ? 'Keep at least one duration active' : undefined}
            onClick={() => vm.edit(d => {
              if (id) d.durations[id].active = !duration.active;
              else d.durations[crypto.randomUUID()] = { minutes, active: true,
                order: Math.max(0, ...entries.map(([, item]) => item.order)) + 1 };
            })}>
            <strong>{minutes} min</strong>{duration?.active && <Check size={16} aria-hidden="true" />}
          </button>
          <small>{!allowed ? 'Not qualified' : duration?.active ? 'Enabled' : 'Disabled'}</small>
          {duration && <label>Display order<input type="number" min="0" value={duration.order} disabled={!allowed}
            onChange={e => vm.edit(d => { d.durations[id].order = e.target.value === '' ? '' : Number(e.target.value); })} /></label>}
          <Problem text={id && vm.errors[id]} />
        </div>;
      })}</div>
      <Problem text={vm.errors.durations} />
    </section>
  </>;
}

function clockMinutes(value) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(value)) return NaN;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

function Band({ period, kind, label }) {
  const start = clockMinutes(period[0]);
  const end = clockMinutes(period[1]);
  if (!(end > start)) return null;
  return <span className={'week-band ' + kind} title={label + ' ' + period.join(' – ')}
    style={{ left: start / 14.4 + '%', width: (end - start) / 14.4 + '%' }} />;
}

function WeekPreview({ draft }) {
  const windows = Object.values(draft.cleaning).filter(window => window.active);
  return <section className="rule-panel week-preview" aria-label="Weekly schedule preview">
    <h3>Weekly schedule preview</h3>
    <div className="week-axis-labels" aria-hidden="true">{['00:00', '06:00', '12:00', '18:00', '24:00'].map(time => <span key={time}>{time}</span>)}</div>
    {weekdays.map(day => {
      const cleaning = windows.filter(window => window.weekday === day);
      const hours = draft.hours[day];
      const description = [hours.length ? 'Open ' + hours.map(period => period.join(' – ')).join(', ') : 'Closed',
        ...cleaning.map(window => 'Cleaning ' + window.period.join(' – '))].join('. ');
      return <div className="week-strip" key={day} role="img" aria-label={days[day] + '. ' + description}>
        <span aria-hidden="true">{days[day].slice(0, 3)}</span>
        <div className="week-track">
          <span className="week-tick quarter" /><span className="week-tick half" /><span className="week-tick three-quarters" />
          {hours.map((period, i) => <Band key={i} period={period} kind="open" label="Open" />)}
          {cleaning.map((window, i) => <Band key={i} period={window.period} kind="cleaning" label="Cleaning" />)}
        </div>
      </div>;
    })}
    <ul className="preview-key"><li><i className="closed" />Closed</li><li><i className="open" />Operating hours</li><li><i className="cleaning" />Scheduled cleaning</li></ul>
  </section>;
}

function Hours({ vm }) {
  const [source, pick] = useState(1);
  const [targets, copy] = useState([]);
  return <>
    <WeekPreview draft={vm.draft} />
    <details className="rule-panel copy-hours"><summary><Copy aria-hidden="true" size={15} /> Copy a daily schedule</summary>
      <label>Copy from<select value={source} onChange={e => { pick(Number(e.target.value)); copy([]); }}>
        {weekdays.map(i => <option key={i} value={i}>{days[i]}</option>)}</select></label>
      <div className="row">{weekdays.filter(i => i !== source).map(i => <label key={i} className="check">
        <input type="checkbox" checked={targets.includes(i)} onChange={e => copy(e.target.checked ? [...targets, i] : targets.filter(x => x !== i))} />{days[i]}</label>)}</div>
      <button disabled={!targets.length || Boolean(vm.errors['day' + source])} onClick={() => {
        vm.edit(d => targets.forEach(i => { d.hours[i] = structuredClone(d.hours[source]); })); copy([]);
      }}>Copy to selected days</button>
    </details>
    <div className="rule-panel week-editor">{weekdays.map(i => <fieldset key={i} className="day-editor" aria-label={days[i]}>
      <div className="panel-heading"><h3>{days[i]}</h3>
        <label className="check"><input type="checkbox" role="switch" aria-label={days[i] + ' open'} checked={Boolean(vm.draft.hours[i].length)}
          onChange={e => vm.edit(d => { d.hours[i] = e.target.checked ? [['', '']] : []; })} />{vm.draft.hours[i].length ? 'Open' : 'Closed'}</label></div>
      {vm.draft.hours[i].map((pair, j) => <div className="period-row" key={j}>
        <Period pair={pair} onChange={value => vm.edit(d => { d.hours[i][j] = value; })} />
        <button aria-label={'Remove ' + days[i] + ' period ' + (j + 1)} onClick={() => vm.edit(d => d.hours[i].splice(j, 1))}>
          <Trash2 aria-hidden="true" size={15} /> Remove</button>
      </div>)}
      <Problem text={vm.errors['day' + i]} />
      <button onClick={() => vm.edit(d => d.hours[i].push(['', '']))}><Plus size={15} aria-hidden="true" />Add period</button>
    </fieldset>)}</div>
  </>;
}

function OccupancyPreview({ vm }) {
  const choices = [...new Set(Object.values(vm.draft.durations).filter(item => item.active).map(item => item.minutes))].sort((a, b) => a - b);
  const [example, setExample] = useState(null);
  const workout = choices.includes(example) ? example : choices[0];
  const buffer = vm.draft.changeoverDurationMinutes;
  return <section className="rule-panel">
    <div className="panel-heading"><div><h3>Occupancy preview</h3><small>Example using an enabled session length.</small></div>
      <label className="inline-field">Workout length<select value={workout} onChange={e => setExample(Number(e.target.value))}>
        {choices.map(minutes => <option key={minutes} value={minutes}>{minutes} min</option>)}
      </select></label></div>
    <div className="occupancy-track" role="img" aria-label={workout + ' minute workout and ' + buffer + ' minute cleaning buffer'}>
      <span className="workout" style={{ flexGrow: workout }} />{buffer > 0 && <span className="cleaning" style={{ flexGrow: buffer }} />}
    </div>
    <div className="panel-heading"><ul className="preview-key">
      <li><i className="workout" />Workout {workout} min</li><li><i className="cleaning" />Buffer {buffer} min</li>
    </ul><strong>{workout + buffer} min total occupancy</strong></div>
  </section>;
}

function Cleaning({ vm }) {
  const windows = Object.entries(vm.draft.cleaning).sort(([, a], [, b]) =>
    weekdays.indexOf(a.weekday) - weekdays.indexOf(b.weekday) || a.period[0].localeCompare(b.period[0]));
  return <>
    <div className="rule-panel settings-rows"><Option vm={vm} name="changeoverDurationMinutes" /></div>
    <OccupancyPreview vm={vm} />
    <section className="rule-panel">
      <div className="panel-heading"><div><h3>Scheduled cleaning</h3><small>Recurring windows block the same period each week.</small></div>
        <button onClick={() => vm.edit(d => { d.cleaning[crypto.randomUUID()] = { weekday: 1, period: ['', ''], active: true }; })}>
          <Plus aria-hidden="true" size={15} /> Add window</button></div>
      {!windows.length && <p className="empty">No recurring cleaning windows.</p>}
      {windows.map(([id, window], index) => <fieldset key={id} className="rule-line" aria-label={'Cleaning window ' + (index + 1)}>
        <div className="period-row">
          <label>Weekday<select value={window.weekday} onChange={e => vm.edit(d => { d.cleaning[id].weekday = Number(e.target.value); })}>
            {weekdays.map(i => <option key={i} value={i}>{days[i]}</option>)}</select></label>
          <Period pair={window.period} onChange={value => vm.edit(d => { d.cleaning[id].period = value; })} />
          {vm.base.cleaning[id] ? <button onClick={() => vm.edit(d => { d.cleaning[id].active = !window.active; })}>
            {window.active ? 'Remove from schedule' : 'Restore to schedule'}
          </button> : <>
            <label className="check"><input type="checkbox" checked={window.active}
              onChange={() => vm.edit(d => { d.cleaning[id].active = !window.active; })} />Active</label>
            <button onClick={() => vm.edit(d => { delete d.cleaning[id]; })}>Remove draft</button>
          </>}
        </div>
        <Problem text={vm.errors[id] || (window.active && vm.errors['clean' + window.weekday])} />
      </fieldset>)}
    </section>
  </>;
}

function ExceptionDialog({ vm, date, close }) {
  const existing = date ? vm.draft.exceptions[date] : null;
  const [day, setDay] = useState(date || '');
  const [period, setPeriod] = useState(existing?.period ?? null);
  const [reason, setReason] = useState(existing?.reason ?? '');
  const validDate = day > vm.root.localDate && (date === day || !vm.draft.exceptions[day]);
  return <Dialog labelledBy="exception-title" onDismiss={close} className="rules-dialog portal-scrollbar">
    <form className="gym-rules dialog-content" onSubmit={e => {
      e.preventDefault();
      if (!validDate) return;
      vm.edit(d => { d.exceptions[day] = { period, reason }; });
      close();
    }}>
      <h2 id="exception-title">{date ? 'Edit exception' : 'Add exception'}</h2>
      <label>Exception date<input data-dialog-focus type="date" required readOnly={Boolean(date)}
        min={nextDay(vm.root.localDate)} value={day} onChange={e => setDay(e.target.value)} /></label>
      {day && !validDate && <Problem text="Choose an unused future date." />}
      <label>Exception type<select value={period ? 'hours' : 'closed'} onChange={e => setPeriod(e.target.value === 'closed' ? null : ['', ''])}>
        <option value="closed">Full-day closure</option><option value="hours">Alternative operating hours</option>
      </select></label>
      {period && <Period pair={period} onChange={setPeriod} />}
      <label>Reason<input value={reason} maxLength={250} required onChange={e => setReason(e.target.value)} /></label>
      <div className="dialog-actions"><button type="button" onClick={close}>Cancel</button>
        <button className="primary" type="submit" disabled={!validDate || !reason.trim()}>Save to draft</button></div>
    </form>
  </Dialog>;
}

function Exceptions({ vm }) {
  const [editing, setEditing] = useState(null);
  const entries = Object.entries(vm.draft.exceptions).sort(([a], [b]) => a.localeCompare(b));
  const future = entries.filter(([date]) => date > vm.root.localDate);
  const history = entries.filter(([date]) => date <= vm.root.localDate);
  function cards(items, editable) {
    return items.map(([date, item]) => <article className="rule-line exception-row" key={date}>
      <div><strong><CalendarDays size={15} aria-hidden="true" /> {date}</strong>
        <small>{item.period ? 'Alternative hours · ' + item.period.join(' – ') : 'Full-day closure'}</small></div>
      <p>{item.reason}</p>
      {editable && <div className="row"><button onClick={() => setEditing(date)}>Edit</button>
        <button onClick={() => vm.edit(d => { delete d.exceptions[date]; })}>Remove</button></div>}
      <Problem text={vm.errors[date]} />
    </article>);
  }
  return <>
    <section className="rule-panel">
      <div className="panel-heading"><div><h3>Upcoming exceptions</h3><small>Exceptions apply to fixed dates in Asia/Colombo.</small></div>
        <button className="primary" onClick={() => setEditing('')}><Plus size={16} aria-hidden="true" /> Add exception</button></div>
      {future.length ? cards(future, true) : <p className="empty">No upcoming exceptions.</p>}
    </section>
    {history.length > 0 && <section className="rule-panel"><h3>Past and current exceptions</h3>{cards(history, false)}</section>}
    {editing !== null && <ExceptionDialog vm={vm} date={editing} close={() => setEditing(null)} />}
  </>;
}

export default function RuleFields({ vm }) {
  const Section = [General, Durations, Hours, Cleaning, Exceptions][vm.section];
  return <Section vm={vm} />;
}
