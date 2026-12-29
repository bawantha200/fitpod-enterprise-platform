import { Link, useOutletContext } from 'react-router-dom';
import { ArrowRight, CalendarDays, CircleCheck, Clock, Dumbbell, Info, ReceiptText } from 'lucide-react';
import { money, typeLabel } from '../models/booking';
import { destinations } from '../models/confirmation';
import { formatHistoryDate, formatSessionRange, formatCompactDuration } from '../models/bookingHistory';
import useConfirmation from '../viewmodels/useConfirmation';
import './confirmation.css';

const messages = {
  unpaid: ['Reservation unpaid', 'Your time is temporarily held. Payment has not been confirmed.'],
  pending: ['Payment pending', 'Payment is still being processed. Check the booking status again before taking further action.'],
  expired: ['Reservation expired', 'The temporary hold has ended. Check My Bookings for the latest status.'],
  cancelled: ['Booking cancelled', 'This session is no longer reserved.'],
  ended: ['Session completed', 'Find your session details in My Bookings.'],
  denied: ['Booking unavailable', 'This booking could not be found for your account.'],
  error: ['Unable to load booking', 'Check your connection and try again.'],
  unsupported: ['See booking details', 'Individual booking confirmation is unavailable for this booking type.'],
  unconfirmed: ['Booking not confirmed', 'The booking status does not confirm a paid session.'],
};

function SessionCard({ booking: b }) {
  const paid = b.group?.participants.filter(person=>person.status==='PAID');
  return <section className="bc-session" aria-label="Confirmed session">
    <div className="bc-pod"><span><Dumbbell size={19}/></span>
      <div><small>FITPOD PRIVATE FITNESS POD</small><h2>{b.pod_name || 'Pod details unavailable'}</h2></div>
    </div>
    <p className="bc-ref">BOOKING REF · {b.id}</p>
    <dl>
      <div><dt><CalendarDays/>Date</dt><dd>{formatHistoryDate(b.start_time) || 'Unavailable'}</dd></div>
      <div><dt><Clock/>Access time</dt><dd>{formatSessionRange(b.start_time,b.end_time)}</dd></div>
      <div><dt><Dumbbell/>Duration · Type</dt><dd>{formatCompactDuration(b.start_time,b.end_time)} · {typeLabel(b.booking_type)}</dd></div>
      {b.group && <>
        <div><dt>Organizer</dt><dd>{b.group.organizer_name}</dd></div>
        <div><dt>Participants ({paid.length})</dt><dd>{paid.map(p=>p.name).join(', ')}</dd></div>
        <div><dt>Your share</dt><dd>{money(b.group.viewer.splitAmount)}</dd></div>
      </>}
    </dl>
    <footer><strong>{b.group?'Group total':'Total paid'}</strong><b>{money(b.total_amount)}</b></footer>
  </section>;
}

function Actions({ path, active }) {
  return <div className="bc-actions">
    {active && <Link className="bc-main" to={path + '#access-pass'}>View Access Pass <ArrowRight size={20}/></Link>}
    <Link className={active ? '' : 'bc-main'} to={path}>View Booking</Link>
    {destinations.receipt ? <Link to={path + '/receipt'}><ReceiptText size={16}/>View Receipt</Link> :
      <button disabled title="Receipt service unavailable">View Receipt · Unavailable</button>}
    <Link className="bc-home" to="/customer/home">Return Home</Link>
  </div>;
}

function Confirmed({ vm, mobile }) {
  const intro = <div className="bc-intro">
    <span className="bc-check"><CircleCheck size={48} strokeWidth={2.4}/></span>
    <strong>PAYMENT SUCCESSFUL</strong>
    <h1>{vm.booking.group?'Your group is booked.':'The pod is yours.'}</h1>
    <p>Your payment is confirmed and your FitPod session is reserved.</p>
  </div>;
  if (mobile) return <>{intro}<SessionCard booking={vm.booking}/><Actions {...vm}/></>;
  return <div className="bc-desktop">
    <div>{intro}<Actions {...vm}/></div>
    <SessionCard booking={vm.booking}/>
  </div>;
}

function Status({ vm }) {
  const [title, copy] = messages[vm.state];
  return <section className="bc-status">
    <Info size={38}/><h1>{title}</h1><p role="status">{copy}</p>
    <div className="bc-actions">
      {['error','pending','unpaid','unconfirmed'].includes(vm.state) &&
        <button className="bc-main" onClick={vm.refresh}>Check status again</button>}
      {vm.state === 'unpaid' && destinations.payment && <Link className="bc-main" to={vm.path + '/payment'}>Continue to payment</Link>}
      {vm.booking && <Link to={vm.path}>View Booking</Link>}
      <Link to="/customer/bookings">My Bookings</Link>
      <Link className="bc-home" to="/customer/home">Return Home</Link>
    </div>
  </section>;
}

export default function BookingConfirmation() {
  const { mobile } = useOutletContext();
  const vm = useConfirmation();
  return <main className="bc" data-state={vm.state}>
    <header><span>{vm.state === 'confirmed' ? 'Booking confirmed' : 'Booking status'}</span>
      {mobile && <Link to="/customer/home">.FitPod</Link>}
    </header>
    {vm.state === 'loading' ? <div className="bc-loading" role="status">Checking booking status…</div>
      : vm.state === 'confirmed' ? <Confirmed vm={vm} mobile={mobile}/> : <Status vm={vm}/>}
  </main>;
}
