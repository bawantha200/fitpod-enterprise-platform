import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Clock3, Eye, EyeOff, QrCode, Users, Wallet, X } from 'lucide-react';
import { accessStatus, countdown, label, money, paymentLabel, typeLabel, validReceipt } from '../models/booking';
import { formatCompactDuration, formatHistoryDate, formatHistoryTime, formatSessionRange } from '../models/bookingHistory';
import { useBookingDetails } from '../viewmodels/useBookings';
import BookingDialog from './BookingDialog';

const stamp = value => [formatHistoryDate(value), formatHistoryTime(value)].filter(Boolean).join(' · ');

function Fields({ rows }) {
  return <dl>{rows.map(([key, value]) => value != null && value !== '' &&
    <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
}

function DigitalPass({ booking, now }) {
  const [visible, setVisible] = useState(false);
  const status = accessStatus(booking, now);
  const demo = booking.passcode_mode === 'DEMO_ONLY';
  const Icon = visible ? EyeOff : Eye;
  return <section id="access-pass" className="bk-pass" aria-label="Smart Pod Access">
    <div>FITPOD / DIGITAL PASS <span data-status={status}>{status}</span></div>
    <h3>{booking.pod_name || 'FitPod Private Fitness Pod'}</h3>
    <p>FitPod member · {booking.id.slice(0,8).toUpperCase()}</p>
    {status === 'ACTIVE' ? <>
      <div className="bk-reveal">{demo ? 'DEVELOPMENT DEMO CODE' : 'SMART LOCK PASSCODE'}
        <button onClick={() => setVisible(!visible)} aria-pressed={visible}><Icon size={15} />{visible ? 'Hide' : 'View'}</button>
      </div>
      <div className="bk-digits">{Array.from(visible ? String(booking.access_passcode) : '••••••', (digit,i) =>
        <b key={i}>{digit}</b>)}</div>
      {demo && <>
        <p className="bk-demo">Demo only. This code will not unlock the pod.</p>
        <div className="bk-qr"><QrCode size={80} strokeWidth={1.8} />DEMO · NOT SCANNABLE</div>
      </>}
    </> : <p className="bk-unavailable">{status === 'EXPIRED' ? 'This access pass has expired.' : 'Access pass is not available for this booking.'}</p>}
    <Fields rows={[
      ['Valid on', formatHistoryDate(booking.start_time)], ['Access time', formatSessionRange(booking.start_time, booking.end_time)],
      ['Duration', formatCompactDuration(booking.start_time, booking.end_time)],
      ['Valid from', stamp(booking.passcode_valid_from)], ['Valid until', stamp(booking.passcode_valid_until)],
    ]} />
  </section>;
}

function Cancellation({ vm }) {
  const { booking: b, action, confirming, setConfirming, busy, confirm } = vm;
  const dismiss = () => setConfirming(false);
  return <>
    {action && <section>
      <h3>Cancellation available for</h3>
      <strong className="bk-countdown lime">{countdown(action.remaining)}</strong>
      <p>{action.paid ? 'Cancellation is available until the countdown ends.' : 'This individual booking is on hold and has not been paid.'}</p>
      <button className="bk-danger" onClick={() => setConfirming(true)}>Cancel Booking</button>
    </section>}
    {confirming && <BookingDialog title="Cancel Booking?" close={dismiss} busy={busy}>
      <h2>Cancel Booking?</h2>
      <strong>{typeLabel(b.booking_type)} · {b.pod_name}</strong>
      <p>{formatHistoryDate(b.start_time)} · {formatSessionRange(b.start_time,b.end_time)}</p>
      <p>Booking total · {money(b.total_amount)}</p>
      {action?.paid && <>
        <strong className="lime">Expected refund · {money(action.refund.amount)}</strong>
        <p>Refund destination · FitPod Wallet</p>
        <div className="bk-policy">
          <strong>What happens next</strong>
          <p>Cancellation revokes the access pass immediately. Your original payment goes to your FitPod Wallet, including payments made by card.</p>
          {b.booking_type === 'SHARED' && <p>This cancels the entire group booking. Each payer receives their own contribution in their Wallet. The amount above is your refund.</p>}
        </div>
      </>}
      {action && !action.paid && <p>This will release your unpaid hold.</p>}
      {!action && !busy && <p role="alert">Cancellation is no longer available.</p>}
      <button className="bk-danger solid" disabled={!action || busy} onClick={confirm}>{busy ? 'Cancelling…' : 'Confirm Cancellation'}</button>
      <button className="bk-keep" disabled={busy} onClick={dismiss}>Keep Booking</button>
    </BookingDialog>}
  </>;
}

function Information({ vm, row }) {
  const { booking: b, now } = vm;
  const group = b.booking_type === 'SHARED';
  const refund = b.paid_refund;
  const ended = b.status === 'CONFIRMED' && b.payment_status === 'COMPLETED' && Date.parse(b.end_time) <= now;
  const status = ended ? 'COMPLETED' : b.status === 'COMPLETED' && b.payment_status !== 'COMPLETED' ? 'PENDING' : b.status;
  return <>
    <DigitalPass booking={b} now={now} />
    <section>
      <h3><CalendarDays />Booking Information</h3>
      <Fields rows={[
        ['Booking ID', b.id], ['Pod', b.pod_name], ['Location', row?.pod_location || '—'], ['Booking type', typeLabel(b.booking_type)],
        ['Booking status', <span data-status={status}>{label(status)}</span>], ['Cancelled at', stamp(b.cancelled_at)],
        ['Created at', stamp(b.created_at)], ['Booking date', formatHistoryDate(b.start_time,true)],
        ['Start time', formatHistoryTime(b.start_time)], ['End time', formatHistoryTime(b.end_time)],
        ['Duration', formatCompactDuration(b.start_time,b.end_time)],
      ]} />
    </section>
    <section>
      <h3><Clock3 />Payment Information</h3>
      <Fields rows={[
        ['Payment method', b.payment_method], ['Payment status', paymentLabel(b.payment_status)],
        ['Total amount', <span className="lime">{money(b.total_amount)}</span>],
        ['Your share', group && b.viewer_share != null ? money(b.viewer_share) : null],
        ['Your payment', group && b.viewer_payment_status ? paymentLabel(b.viewer_payment_status) : null],
        ['Payment date', stamp(b.payment_date)], ['Reference ID', b.transaction_id],
      ]} />
      {row?.payhere_order_id && b.status === 'PENDING' && <p>A PayHere payment is being verified.</p>}
    </section>
    {b.status === 'CANCELLED' && validReceipt(refund) && <section>
      <h3><Wallet />Refund completed</h3>
      <Fields rows={[['Refund amount', money(refund.amount)], ['Refund destination','FitPod Wallet'],
        ['Credited at',stamp(refund.credited_at)], ['Refund reference',refund.id]]} />
      <Link className="bk-keep lime" to="/wallet">Open Wallet</Link>
    </section>}
    <Cancellation vm={vm} />
    {group && <section>
      <h3><Users />Group Booking</h3>
      <Fields rows={[['Your role', b.is_organizer ? 'Organizer' : 'Participant'], ['Group phase', row?.group_phase],
        ['Accepted', row?.group_progress?.accepted], ['Pending', row?.group_progress?.pending]]} />
      <button className="bk-keep" aria-expanded={vm.expanded} onClick={() => vm.setExpanded(!vm.expanded)}>
        {vm.expanded ? 'Hide group details' : 'View group booking'}
      </button>
      {vm.expanded && (vm.group.loading ? <p role="status">Loading group…</p> : vm.group.error
        ? <button className="bk-keep" onClick={vm.group.refresh}>Group unavailable · Retry</button>
        : <Fields rows={[
          ['Organizer', vm.group.data?.organizer], ['Current booking status', label(vm.group.data?.status)],
          ['Current phase', vm.group.data?.phase], ['Your share', money(vm.group.data?.share)],
        ]} />)}
      <Link className="bk-keep lime" to={'/customer/bookings/'+b.id+'/group'}>Group dashboard</Link>
    </section>}
  </>;
}

export default function BookingDetails({ id, mobile, close, row, refreshList }) {
  const vm = useBookingDetails(id, row, refreshList);
  const content = <div className="bk-details">
    {!mobile && <header><h2>Booking Details</h2><button disabled={vm.busy} onClick={close} aria-label="Close details"><X /></button></header>}
    {vm.notice && <p role="status">{vm.notice}</p>}
    {vm.loading ? <div className="bk-skeleton" role="status">Loading details…</div> : vm.error ?
      <section className="bk-empty" role="alert">
        {vm.denied ? 'This booking could not be found.' : 'Could not load booking details.'}
        <button className="bk-primary" onClick={vm.refresh}>Retry</button>
      </section> : <Information vm={vm} row={row} />}
  </div>;
  return mobile ? content : <BookingDialog title="Booking Details" drawer close={close} busy={vm.busy}>{content}</BookingDialog>;
}
