import { useEffect, useRef } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { Clock3, Wallet, ArrowLeft, Plus, Dumbbell, CreditCard } from 'lucide-react';
import { countdown, validId } from '../../bookings/models/booking';
import { formatCompactDuration, formatHistoryDate, formatSessionRange } from '../../bookings/models/bookingHistory';
import { price } from '../models/checkout';
import useCheckout from '../viewmodels/useCheckout';
import './checkout.css';

const messages = {
  loading: 'Checking your reservation and Wallet…',
  paid: 'This booking is already paid.',
  expired: 'Reservation expired. This hold can no longer be paid.',
  closed: 'This booking is closed.',
  denied: 'Booking unavailable for this account.',
  unsupported: 'Group reservations use automatic settlement.',
  unavailable: 'We could not verify this reservation. Check your connection and try again.',
  pending: 'Payment status is unresolved. Check again before making another payment.',
  balance: 'Wallet balance unavailable. Refresh to check your funds.',
  inactive: 'Wallet inactive. Wallet payments are unavailable. Choose PayHere card payment.',
  short: 'Insufficient Wallet balance.',
};
const progress = {
  gateway: 'Opening PayHere...',
  checking: 'Rechecking your total and Wallet…',
  paying: 'Processing Wallet payment…',
  reconciling: 'Verifying payment with FitPod…',
};

function Review({ vm }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return <dialog ref={dialog} className="pay-review" aria-labelledby="pay-review-title"
    onCancel={() => vm.setReview(false)}>
    <h2 id="pay-review-title">{vm.card ? 'Confirm PayHere payment' : 'Confirm Wallet payment'}</h2>
    <p>Pay {price(vm.data.amount)} {vm.card ? 'by PayHere card' : 'from your FitPod Wallet'} for {vm.data.pod}?</p>
    <p>Time remaining · {countdown(vm.left)}</p>
    <button className="pay-action" onClick={vm.confirm}>Confirm payment</button>
    <button className="pay-action secondary" onClick={() => vm.setReview(false)}>Go back</button>
  </dialog>;
}

function Checkout({ id }) {
  const { mobile } = useOutletContext();
  const vm = useCheckout(id);
  const { data, state, phase, path, notice, left } = vm;
  const busy = phase !== 'idle';
  const held = data.state === 'hold';
  const loading = data.state === 'loading';
  const active = held && left > 0;
  const status = progress[phase] || (busy ? messages.loading : messages[state]);
  const back = validId(id) && state !== 'denied' ? path : '/customer/bookings';
  return <main className={'booking-pay' + (mobile ? ' pay-phone' : '')}>
    <Link className="pay-back" to={back}><ArrowLeft size={16}/> {back === path ? 'Booking details' : 'My Bookings'}</Link>
    <header><h1>Booking payment<span>.</span></h1>
      {(active || loading) && <div className="pay-clock"><Clock3 size={17}/> Hold expires in <b>{loading ? '--:--:--' : countdown(left)}</b></div>}
    </header>
    <div className="pay-panels" aria-busy={busy}>
      {(held || loading) && <section className="pay-session">
        <div className="pay-title"><Dumbbell/><h2>{loading ? 'Loading session…' : data.pod}</h2></div>
        <small>Individual booking · {id}</small>
        <dl>
          <div><dt>Date</dt><dd>{loading ? '—' : formatHistoryDate(data.start)}</dd></div>
          <div><dt>Time (Colombo)</dt><dd className="min-w-[11em] text-right">{loading ? '—' : formatSessionRange(data.start, data.end)}</dd></div>
          <div><dt>Duration</dt><dd>{loading ? '—' : formatCompactDuration(data.start, data.end)}</dd></div>
          <div className="pay-total"><dt>Booking total</dt><dd>{loading ? '—' : price(data.amount)}</dd></div>
        </dl>
      </section>}
      <section className="pay-funds">
        {(held || loading) && <>
          <h2>Payment method</h2>
          <div className="pay-methods">
            <button type="button" disabled={busy || data.inactive} aria-pressed={!vm.card} onClick={() => vm.setCard(false)}>
              <Wallet/> FitPod Wallet <small>{price(data.balance)}</small>
            </button>
            <button type="button" disabled={busy} aria-pressed={vm.card} onClick={() => vm.setCard(true)}>
              <CreditCard/> PayHere <small>Card payment</small>
            </button>
          </div>
          {vm.card ? <label>Checkout phone (defaults to profile)
            <input type="tel" autoComplete="tel" maxLength={24} value={vm.phone} disabled={busy}
              onChange={event => vm.setPhone(event.target.value)} aria-invalid={!vm.phoneValid}/>
            {!vm.phoneValid && <small>Enter 7 to 15 digits.</small>}
            <p>PayHere uses your verified account email. Returning here does not confirm payment.</p>
          </label> : <>
          <dl>
            <div><dt>Available balance</dt><dd>{loading ? '—' : price(data.balance)}</dd></div>
            {state === 'short' && <div><dt>Additional amount required</dt><dd>{price(data.amount - data.balance)}</dd></div>}
            {state === 'ready' && <div><dt>Remaining balance</dt><dd>{price(data.balance - data.amount)}</dd></div>}
          </dl></>}
        </>}
        <div role="status">{notice && <p>{notice}</p>}{status && <p>{status}</p>}</div>
        {state === 'short' && !busy && <>
          <p>Adding money does not pay or extend your reservation. Return here to confirm payment.</p>
          <Link className="pay-action" to={'/wallet?bookingId=' + id}><Plus size={18}/> Add Money</Link>
        </>}
        {state === 'ready' && <button className="pay-action" disabled={busy || (vm.card && !vm.phoneValid)}
          onClick={() => vm.setReview(true)}>{vm.card ? "Confirm and Pay" : "Pay"} {price(data.amount)}</button>}
        {state === 'paid' && <Link className="pay-action" to={path + '/success'} replace>View confirmation</Link>}
        {!busy && !['paid', 'closed', 'unsupported', 'denied'].includes(state) &&
          <button className="pay-action secondary" onClick={vm.refresh}>Check status again</button>}
        {!held && !busy && <Link className="pay-back" to="/customer/bookings">My Bookings</Link>}
      </section>
    </div>
    {vm.review && !busy && state === 'ready' && <Review vm={vm}/>}
  </main>;
}

export default function BookingPayment() {
  const id = useParams().bookingId?.toLowerCase();
  return <Checkout key={id} id={id}/>;
}
