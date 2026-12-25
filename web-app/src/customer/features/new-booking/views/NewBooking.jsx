import GroupSetup, { Reconcile } from '../../group-booking/views/GroupSetup';
import { useCreateGroup } from '../../group-booking/viewmodels/useGroups';
import { destinations, paymentHandoff } from '../../bookings/models/confirmation';
import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { CalendarDays, ChevronRight, Clock3, Dumbbell, RefreshCw, Volume2, VolumeX, UserRound, Timer } from 'lucide-react';
import { Roller } from '../../home/views/pages/CustomerHomeMobile';
import PhoneDate from '../../home/views/pages/PhoneDate';
import BookingDialog from '../../bookings/views/BookingDialog';
import { money } from '../../bookings/models/booking';
import useNewBooking from '../viewmodels/useNewBooking';
import { clock } from '../models/availability';
import './newBooking.css';

const dateLabel = date => !date ? "—" : new Date(date + 'T12:00').toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'});
const stamp = time => new Date(time).toLocaleString('en-GB', { timeZone:'Asia/Colombo', dateStyle:'medium', timeStyle:'short' });

function Pod({ vm }) {
  const { pod, pods, select, options } = vm;
  return <section className="nb-pod">
    <h2>Selected Pod <Dumbbell size={19} /></h2>
    <div className="nb-card">
      {pod ? <>
        {pods.length > 1 ? <select aria-label="Change Pod" value={pod.id} onChange={e => select({ pod:e.target.value })}>
          {pods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select> : <strong>{pod.name}</strong>}
        <p>{pod.location || 'Private Fitness Pod'}</p>
        <small>Prices shown for each available time</small>
      </> : options.loading ? <p>Loading available pods…</p> : options.error ?
        <button onClick={options.refresh}>Unable to load pods or durations · Retry</button> : <p>No pods available</p>}
    </div>
  </section>;
}

function Calendar({ vm }) {
  return <section className="nb-date">
    <h2>Select Date <CalendarDays size={19} /></h2>
    {!vm.today && <div aria-hidden="true" style={{height:350}}/>}
    <PhoneDate inline date={vm.date} today={vm.today} lastDate={vm.lastDate} setDate={date => vm.select({date})} />
    <div className="nb-picked"><small>SELECTED DATE</small>{dateLabel(vm.date)}</div>
  </section>;
}

function TimePicker({ vm }) {
  const { schedule, slot, starts, ends, select, durations } = vm;
  const [sound, setSound] = useState(true);
  function play(src) {
    if (!sound) return;
    const audio = new Audio(src);
    audio.volume = .25;
    audio.play().catch(() => {});
  }
  const loading = vm.options.loading || schedule.loading;
  const empty = loading ? 'Loading…' : 'No times';
  return <section className="nb-time">
    <h2>Select Time <Clock3 size={19} /></h2>
    <div className="phone-clock">
      <div className="flex gap-3">
        <Roller label="START TIME" play={play} values={starts} value={ends[0]?.minute} empty={empty}
          select={start => select({ start })} />
        <Roller label="END TIME" play={play} values={ends.map(s => s.minute + s.length)}
          value={slot && slot.minute + slot.length} empty={empty} select={end => select({ start:ends[0].minute, length:end-ends[0].minute })} />
      </div>
      <div className="nb-row">DURATION <b>{slot ? slot.length + ' min' : '—'}</b>
        <button role="switch" aria-label="Time picker sound" aria-checked={sound} onClick={() => setSound(!sound)}>
          {sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
      </div>
    </div>
    <div className="nb-length">{!durations && Array.from({ length:5 }, (_,i) => <span key={i} aria-hidden="true" />)}{durations?.map(d => <button key={d.id}
      aria-pressed={slot?.durationId === d.id} disabled={!ends.some(s => s.durationId === d.id)}
      onClick={() => select({ start: ends[0].minute, length:d.durationMinutes })}>{d.durationMinutes} min</button>)}</div>
  </section>;
}

function Availability({ vm }) {
  const { schedule, times, select, slot } = vm;
  const data = schedule.data;
  const list = useRef(null);
  useLayoutEffect(() => {
    const el = list.current;
    const selected = el?.querySelector('[aria-pressed=true]');
    if (selected) el.scrollTop = selected.offsetTop - selected.clientHeight - 6;
  }, [slot]);
  return <section className="nb-availability nb-card" aria-busy={schedule.loading || vm.options.loading}>
    <h2>Pod Availability <button aria-label="Refresh availability" disabled={!data || schedule.loading} onClick={schedule.refresh}><RefreshCw size={17}/></button></h2>
    {schedule.error ? <button role="alert" onClick={schedule.refresh}>Unable to load availability · Retry</button> :
      !data ? <p role="status">{schedule.loading || vm.options.loading ? 'Checking live availability…' : 'No selectable pod or duration.'}</p> : <>
        <p>{data.operatingHours.map(h => h.openTime.slice(0,5) + ' – ' + h.closeTime.slice(0,5)).join(', ') || 'Closed'} · {data.timezone}</p>
        <p>{vm.starts.length ? 'Select a start and duration · Unavailable times are crossed out' : 'No available times. Try another date.'}</p>
        <div ref={list} className="nb-slots">{times.map(([start,choices]) =>
          <button key={start} disabled={!choices.length} aria-pressed={vm.ends[0]?.minute === start}
            onClick={() => select({ start })}>{clock(start)}</button>)}</div>
        {slot && <div className="nb-timeline">
          <strong>Selected Session</strong>
          <p>{clock(slot.minute)} – {clock(slot.minute + slot.length)} · Workout</p>
          {data.buffer > 0 && <p>{data.buffer} min changeover until {clock(slot.minute + slot.length + data.buffer)}</p>}
        </div>}
      </>}
  </section>;
}

function Summary({ vm }) {
  const { slot, pod, date } = vm;
  return <div className="nb-summary">
    <h2>Booking Summary</h2>
    <dl>
      {Object.entries({ Pod:pod?.name, Date:dateLabel(date), 'Start Time':slot && clock(slot.minute),
        'End Time':slot && clock(slot.minute + slot.length), Duration:slot && slot.length + ' min',
        'Booking Type':vm.group?'Group':'Individual' }).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}
      {!slot && <div aria-hidden="true" />}
      {slot?.pricingSegments?.map((s,i) => <div key={i}><dt>{s.ruleName} · {s.durationMinutes} min</dt><dd>{money(s.amount)}</dd></div>)}
      <div className="nb-total"><dt>Total Price</dt><dd>{money(slot?.price)}</dd></div>
    </dl>
  </div>;
}

function Reservation({ vm }) {
  const navigate = useNavigate();
  const { hold, seconds, recovery } = vm;
  const handoff = paymentHandoff(hold, seconds);
  const close = () => navigate('/customer/bookings', {replace:true});
  const timer = [Math.floor(seconds/60),seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  return <BookingDialog title="Temporary reservation" close={close}>
    <div className="nb-dialog">
      <small>YOUR TEMPORARY RESERVATION</small>
      <h2 role="timer" className={seconds < 60 ? 'nb-warning' : ''}><Timer />{timer}</h2>
      <strong>{hold.pod_name || vm.pods.find(p => p.id === hold.pod_id)?.name}</strong>
      <p>{stamp(hold.start_time)} – {stamp(hold.end_time)} · Sri Lanka</p>
      <strong>{money(hold.total_amount)}</strong>
      {seconds ? <>
        <p>Unpaid hold. Your booking is not confirmed.</p>
        {recovery.error ? <button onClick={recovery.refresh}>Could not refresh reservation · Retry</button>
          : recovery.loading ? <p>Checking reservation…</p>
          : destinations.payment && handoff ? <Link className="nb-cta" {...handoff}>Continue to payment</Link>
          : <p role="status">Online booking payment is currently unavailable.</p>}
        <Link className="nb-cta" to={'/customer/bookings/' + hold.id}>View details and cancellation</Link>
      </> : <><p role="alert">This reservation has expired.</p>
        <button className="nb-cta" onClick={vm.restart}>Find another time</button></>}
      <button onClick={close}>My Bookings</button>
    </div>
  </BookingDialog>;
}

export default function NewBooking() {
  const { mobile } = useOutletContext();
  const vm = useNewBooking();
  const request = useCreateGroup(vm.groupRejected);
  if (request.pending) return <Reconcile request={request}/>;
  const close = () => vm.setReview(null);
  return <main className="nb">
    {mobile ? <header className="bk-head"><span/><h1>New Booking</h1><Link to="/customer/home"><b>.</b>FitPod</Link></header> :
      <header className="nb-top"><h1>New Booking<b>.</b></h1>
        <ol>{['Session','Review','Reservation'].map((s,i) => <li key={s}
          aria-current={(vm.hold ? 2 : vm.review ? 1 : 0) === i ? 'step' : undefined}>{i+1} · {s}</li>)}</ol></header>}
    {mobile && <div className="nb-intro"><strong>Reserve your time.</strong><p>Make time for you.</p></div>}
    <div className="nb-grid">
      <div><Pod vm={vm}/><Calendar vm={vm}/></div>
      <div><TimePicker vm={vm}/>
        <section><h2>Booking Type</h2><div className="phone-types"><button aria-pressed={!vm.group} onClick={()=>vm.select({type:'individual'})}><UserRound size={16}/> Individual</button>
          <button aria-pressed={vm.group} onClick={()=>vm.select({type:'group'})}>Group</button></div></section>
        <Availability vm={vm}/>
      </div>
      <aside>
        {mobile && <section className="nb-card"><b>Your space. Your pace.</b><p>The pod is reserved exclusively for your selected booking.</p></section>}
        <section className="nb-card">
          <Summary vm={vm}/>
          <p role="status">{vm.notice || (vm.recovery.loading ? 'Checking temporary reservations…' : 'Review before placing an unpaid hold.')}</p>
          {vm.recovery.error && <button onClick={vm.recovery.refresh}>Could not check reservations · Retry</button>}
          <button className="nb-cta" disabled={!vm.ready} onClick={() => vm.setReview(vm.slot)}>{vm.group?'Select friends':'Review booking'} <ChevronRight size={18}/></button>
        </section>
        <Link className="nb-history" to="/customer/bookings">My Bookings</Link>
      </aside>
    </div>
    {vm.hold ? <Reservation vm={vm}/> : vm.review && vm.group ? <GroupSetup vm={vm} close={close} request={request}/> : vm.review && <BookingDialog title="Review booking" close={close} busy={vm.busy}>
      <div className="nb-dialog">
        {vm.review === vm.slot ? <Summary vm={vm}/> : <p role="alert">This selection is no longer available.</p>}
        <p>The server rechecks availability and price. This only reserves your time temporarily. No payment will be taken.</p>
        <button className="nb-cta" disabled={!vm.ready || vm.review !== vm.slot} onClick={vm.submit}>{vm.busy ? 'Reserving…' : 'Reserve temporarily'}</button>
        <button disabled={vm.busy} onClick={close}>Edit session</button>
      </div>
    </BookingDialog>}
  </main>;
}
