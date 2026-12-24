import { plannerLink } from '../../../new-booking/models/availability';
import tick from '../../assets/picker-tick.wav';
import settleSound from '../../assets/picker-settle.wav';
import PhoneDate from './PhoneDate';
import { useState, useRef, useLayoutEffect } from 'react';
import { Link } from 'react-router-dom';
import { Dumbbell, CalendarDays, ChevronRight, Coffee, Salad, MessageCircle, Volume2, VolumeX } from 'lucide-react';


function clock(minutes) {
  const hours = Math.floor(minutes / 60) % 24;
  return [String(hours % 12 || 12).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0'), hours < 12 ? 'AM' : 'PM'];
}

export function Roller({ label, values, value, select, empty, play }) {
  const wheel = useRef(null);
  const selected = values.indexOf(value);
  useLayoutEffect(() => {
    const el = wheel.current;
    if (el && selected >= 0) el.scrollTop = selected * 49;
  }, [selected]);
  function settle(event) {
    const el = event.currentTarget;
    const index = Math.round(el.scrollTop / 49);
    if (Math.abs(el.scrollTop - index * 49) < 0.6 && values[index] != null && index !== selected) {
      select(values[index]);
      play(tick);
    }
  }
  return <div className="phone-roller">
    {label}
    {values.length ? <div ref={wheel} role="listbox" aria-label={label} tabIndex={0}
      onScroll={settle} aria-activedescendant={label.slice(0, 3) + selected}
      onKeyDown={event => {
        if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const next = selected + (event.key === 'ArrowDown' ? 1 : -1);
        if (values[next] != null) select(values[next]);
      }}>
      {values.map((v, index) => {
        const [time, period] = clock(v);
        return <div key={v} id={label.slice(0, 3) + index} role="option" aria-selected={value === v}
          onClick={() => { select(v); play(settleSound); }}>{time} <small>{period}</small></div>;
      })}
    </div> : <div className="roller-empty">{empty}</div>}
  </div>;
}

function PhonePlanner({ plan, minutes, durations }) {
  const { date, start, setStart, length, setLength, type, setType } = plan;
  const [sound, setSound] = useState(true);
  function play(src) {
    if (!sound) return;
    const player = new Audio(src);
    player.volume = src === tick ? 0.25 : 0.32;
    player.play().catch(() => {}); // Mobile browsers can block audio during scrolling.
  }
  const starts = Array.from({ length: plan.step ? 1440 / plan.step : 0 }, (_,i) => i * plan.step);
  const ends = minutes?.map(m => start + m) ?? [];
  const hours = Math.floor(length / 60);
  const duration = length && [hours + (hours === 1 ? ' hour' : ' hours'), length % 60 ? (length % 60) + ' minutes' : ''].join(' ').trim();
  return <section id="plan" tabIndex={-1} className="phone-panel">
    <h2>Book Your Pod <CalendarDays size={19} /></h2>
    <PhoneDate {...plan} />
    <div className="phone-clock">
      <div className="flex gap-3">
        <Roller play={play} label="START TIME" values={starts} value={start} select={setStart} />
        <Roller play={play} label="END TIME" values={ends} value={start + length} select={end => setLength(end - start)}
          empty={durations.data || durations.message ? 'No available ends' : 'Loading…'} />
      </div>
      <div className="flex items-center justify-between min-h-11 mt-1">DURATION
        <b className="ml-auto min-w-12 text-right">{duration || (durations.data || durations.message ? '—' : '')}</b>
        <button role="switch" aria-label="Time picker sound" aria-checked={sound}
          onClick={() => setSound(!sound)}>{sound ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
      </div>
      {durations.message && <button onClick={durations.retry}>Durations unavailable · Retry</button>}
    </div>
    <div className="phone-types">{['Individual','Group'].map(item =>
      <button key={item} aria-pressed={type === item} onClick={() => setType(item)}>{item}</button>)}</div>
    <div className="phone-price">{!date || new Date(date + 'T00:00+05:30').getTime() + start * 60000 <= plan.now
      ? 'Choose a future start time' : length ? duration + ' · Ends ' + clock(start + length).join(' ') : 'Select an available time'}<b>--</b></div>
    {length && starts.includes(start) && <Link className="nb-cta" to={plannerLink(plan) + (type === 'Group' ? '&type=group' : '')}>Check availability <ChevronRight size={18} /></Link>}
  </section>;
}

export default function CustomerHomeMobile({ name, model, plan, session, summaries }) {
  const { banner, pods, pod, minutes, durations } = model;
  const [failed, setFailed] = useState('');
  return <main className="phone-home">
    <div className="phone-welcome">
      <div>Welcome Back!<h1>{name}</h1></div>
      <strong>YOUR SPACE. YOUR PACE.</strong>
    </div>
    <section className="phone-hero">
      {banner?.image_url && failed !== banner.image_url &&
        <img src={banner.image_url} alt="" onError={() => setFailed(banner.image_url)} />}
      {model.bannerLoading ? <div className="h-7 w-44 rounded bg-white/10" aria-label="Loading banner" />
        : <strong>{banner?.title || 'Big energy. Just your space.'}</strong>}
    </section>
    <section className="phone-pod">
      <h2><Dumbbell size={19} />{pod?.name || 'FitPod Private Fitness Pod'}</h2>
      <p>Up to 4 · Treadmill · Dumbbells · Bench · Mat</p>
      {!pods.data && !pods.message ? <div className="rounded bg-white/5" role="status" aria-label="Loading available pods">
        <strong className="invisible">Pricing shown per available time</strong>
        <span className="w-10 shrink-0" />
      </div> :
        <div><strong>{pod ? 'Pricing shown per available time' : 'Pod unavailable'}</strong>
        {pods.message ? <button onClick={pods.retry}>Unable to load pods · Retry</button> : <span>{pod?.location || 'Available at selected times'}</span>}</div>}
    </section>
    <PhonePlanner plan={plan} durations={durations} minutes={minutes} />
    <section id="bookings" tabIndex={-1}>
      <h2>Your next private session</h2>
      <div className="phone-panel">{session}
        <Link className="phone-outline" to="/customer/bookings">View Bookings</Link>
      </div>
    </section>
    <section>
      <h2>Fuel your next move <Link to="/cafe-order">VIEW ALL</Link></h2>
      <div className="flex gap-3">{[[Coffee,'Protein Smoothie'],[Salad,'Energy Bowl']].map(([Icon,title]) =>
        <Link className="phone-snack" key={title} to="/cafe-order"><span><Icon size={34} strokeWidth={1.6} /></span>{title}</Link>)}</div>
    </section>
    <Link to="/contact" className="phone-panel phone-help"><MessageCircle />
      <div><strong>Need a hand?</strong><p>Contact FitPod about bookings, payments and more.</p></div><ChevronRight /></Link>
    <section><h2>Inside FitPod</h2>
      <div className="phone-panel phone-update"><small>WHAT’S NEW</small><strong>Your time, down to the minute.</strong><p>Enjoy your private workout session at your own pace.</p></div>
      <div className="phone-panel phone-update"><small>CAFE UPDATE</small><strong>Fuel your next move.</strong><p>Discover fresh options from our nutrition cafe.</p></div>
    </section>
    <div id="activity" tabIndex={-1}>{summaries}</div>
  </main>;
}
