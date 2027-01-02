import DigitalPass from './DigitalPass';
import { Link } from 'react-router-dom';
import { CalendarDays, Clock3, Users, Wallet, X } from 'lucide-react';
import { countdown, label, money, paymentLabel, typeLabel, validReceipt, validCardRefund, isCardRefund } from '../models/booking';
import { formatCompactDuration, formatHistoryDate, formatHistoryTime, formatSessionRange } from '../models/bookingHistory';
import { useBookingDetails } from '../viewmodels/useBookings';
import BookingDialog from './BookingDialog';

const stamp = value => [formatHistoryDate(value), formatHistoryTime(value)].filter(Boolean).join(' · ');

function Fields({ rows }) {
  return <dl>{rows.map(([key, value]) => value != null && value !== '' &&
    <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>;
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
        <p>Refund destination · {isCardRefund(action.refund) ? 'Original payment method' : 'FitPod Wallet'}</p>
        <div className="bk-policy">
          <strong>What happens next</strong>
          <p>Cancellation revokes the access pass immediately. {isCardRefund(action.refund) ? 'Your refund will be returned to your original payment method. Processing times may vary depending on PayHere and your bank.' : 'Your eligible payment is credited to your FitPod Wallet.'}</p>
          {b.booking_type === 'SHARED' && <p>This cancels the entire group booking. Each payer receives their eligible contribution through their original payment method. The amount above is your refund.</p>}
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
    <DigitalPass key={b.id} id={b.id} />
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
      {b.payment_status === 'COMPLETED' && b.viewer_payment_status === 'SUCCESS' &&
        <Link className="bk-keep lime" to={'/customer/bookings/' + b.id + '/receipt'}>View payment receipt</Link>}
      {!group && b.is_organizer && b.status === 'PENDING' && b.payment_status === 'PENDING' &&
        <Link className="bk-keep lime" to={'/customer/bookings/' + b.id + '/payment'}>Review payment</Link>}
      {row?.payhere_order_id && b.status === 'PENDING' && <p>A PayHere payment is being verified.</p>}
    </section>
    {b.status === 'CANCELLED' && validCardRefund(refund) && <section>
      <h3><Wallet />{label(refund.status)}</h3>
      <Fields rows={[[ 'Refund amount', money(refund.amount)], ['Refund destination', 'Original payment method']]} />
      {refund.status === 'REFUND_FAILED' && <p>Contact support about this refund.</p>}
    </section>}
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
