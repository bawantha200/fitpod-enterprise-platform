import { plannerLink } from '../../../new-booking/models/availability';
import CustomerHomeMobile from './CustomerHomeMobile';
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowUpRight, CalendarDays, ChevronDown, ChevronUp, Coffee, KeyRound, Activity, Users, Wallet, Timer } from 'lucide-react';
import { useCustomerHome, usePass } from '../../viewmodels/useCustomerHome';

function Status({ resource, children }) {
  if (resource.message) return <p role="alert">{resource.message} <button onClick={resource.retry}>Retry</button></p>;
  return resource.data == null ? <p role="status">Loading…</p> : children;
}

function Drum({ label, values, value, change }) {
  const index = values.indexOf(value);
  const step = by => change(values[(index + by + values.length) % values.length]);
  return <div className="cp-drum">
    <button aria-label={'Increase ' + label} onClick={() => step(1)}><ChevronUp /></button>
    <select aria-label={label} value={value} onChange={e => change(e.target.value)}>
      {values.map(v => <option key={v}>{v}</option>)}
    </select>
    <button aria-label={'Decrease ' + label} onClick={() => step(-1)}><ChevronDown /></button>
  </div>;
}

const hours = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
function usePlan({ now, minutes, choices, date, setDate }) {
  const { today, lastDate, availabilityIntervalMinutes: step } = choices || {};
  const [start, setStart] = useState(18 * 60);
  const [length, setLength] = useState(null);
  const [type, setType] = useState('Individual');
  return { today, lastDate, step, date:date || today || '', setDate, start, setStart, length: length == null ? minutes?.[0] : minutes?.includes(length) ? length : null,
    setLength, type, setType, now };
}

function Planner({ plan, durations, minutes }) {
  const { today, date, setDate, start, setStart, length, setLength, now } = plan;
  const hour = hours[(Math.floor(start / 60) + 11) % 12];
  const minute = String(start % 60).padStart(2, '0');
  const period = start >= 720 ? 'PM' : 'AM';
  const setHour = value => setStart(Number(value) % 12 * 60 + Number(minute) + (period === 'PM' ? 720 : 0));
  const setMinute = value => setStart(start - Number(minute) + Number(value));
  const setPeriod = value => { if (value !== period) setStart((start + 720) % 1440); };
  const time = String(Number(hour) % 12 + (period === 'PM' ? 12 : 0)).padStart(2, '0') + ':' + minute;
  return <section className="cp-card cp-plan" id="plan" tabIndex={-1}>
    <h2><Timer />Quick booking</h2>
    <label>Session date<input type="date" value={date} min={today} disabled={!today} max={plan.lastDate || undefined} onChange={e => setDate(e.target.value)} /></label>
    <div className="flex justify-between text-xs text-adm-muted">Start time <span>{plan.step && plan.step + "-minute intervals"}</span></div>
    <div className="cp-clock">
      <Drum label="Hour" values={hours} value={hour} change={setHour} />:
      <Drum label="Minutes" values={Array.from({ length: plan.step ? 60 / plan.step : 0 }, (_,i) => String(i * plan.step).padStart(2,'0'))} value={minute} change={setMinute} />
      <Drum label="Period" values={['AM','PM']} value={period} change={setPeriod} />
    </div>
    <fieldset><legend>Duration</legend>
      <Status resource={durations}>
        <div className="flex flex-wrap gap-2">{minutes?.map(m =>
          <button key={m} aria-pressed={length === m} onClick={() => setLength(m)}>{m} min</button>)}</div>
        {!minutes?.length && <p>No durations available.</p>}
      </Status>
    </fieldset>
    <p>{!date || Date.parse(date + 'T' + time + '+05:30') <= now ? 'Choose a future start time.' :
      'Check live times and pricing before reserving.'}</p>
    {length && start % plan.step === 0 ? <Link className="nb-cta" to={plannerLink(plan)}>Check availability <ArrowUpRight size={17} /></Link> : <p>Select a valid time and duration.</p>}
  </section>;
}

function Access({ booking, now }) {
  const { check, hide, message, code } = usePass(booking.id, now);
  return <div className="mt-4">
    <button onClick={code ? hide : check}><KeyRound size={16} />{code ? 'Hide pass' : 'Smart Pod Access'}</button>
    <p aria-live="polite">{code ? 'Demo pass · ' + code : message}</p>
  </div>;
}

function Session({ booking, now }) {
  return <>
    <strong>{booking.pod_name || 'Fitness pod'}</strong>
    <p>{new Date(booking.start_time).toLocaleString('en-LK', { dateStyle: 'medium', timeStyle: 'short' })}</p>
    <Link className="mt-3 text-adm-lime" to={'/customer/bookings/' + encodeURIComponent(booking.id)}>View booking <ArrowUpRight size={15} /></Link>
    <Access key={booking.id} booking={booking} now={now} />
  </>;
}

export default function CustomerHome() {
  const { name, mobile } = useOutletContext();
  const model = useCustomerHome();
  const { bookings, wallet, invites, durations, minutes, upcoming, current, pending, now } = model;
  const plan = usePlan(model);
  const balance = <section className="cp-card cp-money">
        <h2><Wallet />Wallet balance</h2>
        <Status resource={wallet}><strong>LKR {wallet.data?.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</strong></Status>
        <Link to="/wallet">Open wallet <ArrowUpRight size={17} /></Link>
      </section>;
  const session = <Status resource={bookings}>
          {current && <><Session booking={current} now={now} /><h2 className="mt-5">Upcoming booking</h2></>}
          {upcoming.length ? <Session booking={upcoming[0]} now={now} /> : mobile ? <><strong>No upcoming bookings</strong><p>You don't have any upcoming paid sessions.</p></> : <p>No upcoming confirmed bookings.</p>}
        </Status>;
  const summaries = <div className="cp-summaries">
      <section className="cp-card"><h2><Activity /><Link to="/customer/bookings">Booking activity</Link></h2>
        <Status resource={bookings}>{bookings.data?.length
          ? <p>{upcoming.length} upcoming · {bookings.data.filter(b => b.status === 'COMPLETED').length} completed</p>
          : <p>No booking history yet.</p>}</Status>
      </section>
      <section className="cp-card"><h2><Users /><Link to="/customer/invitations">Group invitations</Link></h2>
        <Status resource={invites}>{pending?.length
          ? <Link to="/customer/invitations">{pending.length} pending · Respond</Link>
          : <p>No pending invitations.</p>}</Status>
      </section>
      {mobile ? balance : <section className="cp-card"><h2><Coffee />Café</h2>
        <Link to="/cafe-order">Explore menu <ArrowUpRight size={16} /></Link>
      </section>}
    </div>;
  if (mobile) return <CustomerHomeMobile {...{ name, model, plan, session, summaries }} />;
  return <main className="cp-home">
    <h1>Welcome back, <span>{name.split(/\s+/)[0]}.</span></h1>
    <div className="cp-grid">
      <Planner plan={plan} durations={durations} minutes={minutes} />
      {balance}
      <section className="cp-card" id="bookings" tabIndex={-1}>
        <h2><CalendarDays />{current ? 'Current session' : 'Upcoming booking'}</h2>
        {session}
      </section>
    </div>
    {summaries}
  </main>;
}
