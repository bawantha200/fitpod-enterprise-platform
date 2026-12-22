import { memo } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ChevronRight, RefreshCw, Ticket, Users } from 'lucide-react';
import { formatHistoryDate, formatCompactDuration, formatHistoryTime, formatSessionRange } from '../models/bookingHistory';
import { countdown, label, money, paymentLabel, typeLabel } from '../models/booking';
import { useBookings } from '../viewmodels/useBookings';
import BookingFilters from './BookingFilters';
import BookingDetails from './BookingDetails';
import './bookings.css';

const path = '/customer/bookings';

function Summary({ counts, mobile }) {
  const total = counts?.total ?? '—';
  return <section className="bk-summary" aria-label="Booking summary">
    {mobile ? <>
      <div className="bk-disc">
        <svg viewBox="0 0 84 84" aria-hidden="true">
          <circle cx="42" cy="42" r="39" fill="#262828" stroke="#484b4b" strokeWidth="3" />
          <path d="M8 20 A40 40 0 0 1 55 4" stroke="#b6ff00" fill="none" />
          {[0,120,240].map(angle => <path key={angle} transform={'rotate('+angle+' 42 42)'} stroke="#646868"
            fill="#111" d="M29 15 Q42 9 55 15 Q58 17 56 20 L53 24 Q51 26 48 24 Q42 21 36 24 Q33 26 31 24 L28 20 Q26 17 29 15 Z" />)}
        </svg>
        <strong>{total}<small>BOOKINGS</small></strong>
      </div>
      <div className="bk-motto">YOUR BOOKING HISTORY<strong>Every session counts.</strong></div>
      <div className="bk-cable" aria-hidden="true"><i /></div>
    </> : <div><span>All bookings</span><b>{total}</b></div>}
    <div className="bk-stats">
      {['completed','upcoming','cancelled'].map(key => <div key={key}>
        <span>{label(key)}</span><b data-status={key.toUpperCase()}>{counts?.[key] ?? '—'}</b>
      </div>)}
    </div>
  </section>;
}

const BookingCard = memo(function BookingCard({ booking: b, now }) {
  const group = b.booking_type === 'SHARED';
  const progress = b.status === 'PENDING' && b.group_progress;
  const left = Date.parse(b.group_deadline || b.hold_expires_at) - now;
  const Icon = group ? Users : CalendarDays;
  return <Link className="bk-card" to={path + '/' + b.id + (progress ? '/group' : '')} state={{ fromBookings: true }}>
    <div className="bk-identity">
      <span className="bk-icon"><Icon /></span>
      <div><h3>{b.pod_name || 'Fitness pod'}</h3>
        <p>{b.pod_location || 'Location unavailable'} · {typeLabel(b.booking_type)}</p>
        <small>#{b.id.slice(0,8).toUpperCase()}</small>
      </div>
    </div>
    <div className="bk-status">
      <strong data-status={b.status}>{label(b.status)}</strong>
      <span data-status={b.payment_status === 'COMPLETED' ? 'PAID' : b.payment_status}>{paymentLabel(b.payment_status)}</span>
    </div>
    <div className="bk-time">
      <div><strong>{formatHistoryDate(b.start_time, true) || 'Date unavailable'}</strong>
        <p>{formatSessionRange(b.start_time,b.end_time)}</p></div>
      <span>{formatCompactDuration(b.start_time,b.end_time)}</span>
      <div><b className="lime">{money(b.total_amount)}</b><p>Booking total</p></div>
    </div>
    {progress ? <div className="bk-progress">
      <strong>{b.group_ready ? 'Settling wallet payments' : b.group_round === 2 ? 'Booking review' : 'Awaiting responses'}</strong>
      {left > 0 && ' · ' + countdown(left)}
      <p>{progress.accepted} accepted · {progress.pending} pending · {progress.declined} rejected · {progress.expired} expired</p>
      <p>Estimated share {money(progress.estimated_share)}</p>
    </div> : group && b.viewer_share != null && <p className="bk-progress">Your share {money(b.viewer_share)}</p>}
    <p className="bk-created">Booked on {formatHistoryDate(b.created_at) || '—'} · {formatHistoryTime(b.created_at)}</p>
    <ChevronRight className="bk-arrow" size={17} />
  </Link>;
});

export default function BookingsPage() {
  const { bookingId } = useParams();
  const id = bookingId?.toLowerCase();
  const { mobile } = useOutletContext();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { list, rows, counts, now, filters, setFilters, pending, matches, refresh } = useBookings();
  const close = () => state?.fromBookings ? navigate(-1) : navigate(path, { replace: true });
  return <main className="bk bk-page">
    {mobile && <header className="bk-head">
      {id ? <button onClick={close} aria-label="Back to bookings"><ArrowLeft /></button> : <span />}
      <h1>{id ? 'Booking Details' : 'My Bookings'}</h1>
      <Link to="/customer/home"><span className="lime">.</span>FitPod</Link>
    </header>}
    <div hidden={mobile && Boolean(id)} className="bk-list">
      {!mobile && <header className="bk-heading">
        <div><h1>My Bookings<span className="lime">.</span></h1><p>Review your sessions, payments and access passes.</p></div>
        <button onClick={refresh} disabled={list.loading}><RefreshCw size={16} />Refresh</button>
      </header>}
      <Summary counts={counts} mobile={mobile} />
      <BookingFilters filters={filters} setFilters={setFilters} />
      <div className="bk-results" aria-live="polite">
        {list.loading ? 'Loading bookings…' : list.error ? 'Bookings unavailable' : matches.length + ' matching booking' + (matches.length === 1 ? '' : 's')}
        <button className="bk-invites" onClick={() => navigate('/customer/invitations')}>
          <Users size={16} /> {pending ? pending+' pending' : 'Invitations'}</button>
        {mobile && <button onClick={refresh} disabled={list.loading} aria-label="Refresh bookings"><RefreshCw size={15} /></button>}
      </div>
      {list.loading ? <div className="bk-skeleton" aria-hidden="true" /> : list.error ?
        <section className="bk-empty" role="alert">Could not load your bookings.<button className="bk-primary" onClick={list.refresh}>Retry</button></section>
        : !matches.length ? <section className="bk-empty"><Ticket className="lime" />
          <h2>{rows.length ? 'No matching bookings' : 'No bookings yet'}</h2>
          <p>{rows.length ? 'Try a different filter or reset the filters.' : 'Your FitPod sessions will appear here once you book.'}</p>
          {!rows.length && <Link className="bk-primary" to="/customer/booking/new">New Booking</Link>}
        </section> : matches.map(b => <BookingCard key={b.id} booking={b} now={b.group_progress ? now : undefined} />)}
    </div>
    {id && <BookingDetails key={id} id={id} row={rows.find(b => b.id === id)} refreshList={list.refresh} mobile={mobile} close={close} />}
  </main>;
}
