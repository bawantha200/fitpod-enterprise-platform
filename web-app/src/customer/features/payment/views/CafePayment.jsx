import { useEffect, useRef } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Coffee, Wallet, CheckCircle2, Plus, Printer } from 'lucide-react';
import { price } from '../models/checkout';
import { paymentPath } from '../models/cafeCheckout';
import useCafePayment from '../viewmodels/useCafePayment';
import './checkout.css';
import './cafePayment.css';

const messages = {
  loading: 'Checking your order…',
  disabled: 'Café payment is not available yet',
  denied: 'Order unavailable for this account.',
  unavailable: 'Payment details unavailable. Check again before paying.',
  unresolved: 'Payment outcome unresolved. Check the status again before making another payment.',
  closed: 'Wallet payment is unavailable for this order.',
  unconfirmed: 'Payment has not been confirmed.',
  balance: 'Wallet balance unavailable. Refresh to check your funds.',
  short: 'Insufficient Wallet balance.',
};
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Colombo' });

function Review({ vm }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="pay-review" aria-labelledby="cafe-review" onCancel={() => vm.setReview(false)}>
    <h2 id="cafe-review">Confirm Wallet payment</h2>
    <p>Pay {price(vm.data.amount)} for this Café order from your FitPod Wallet?</p>
    <p>{vm.data.id}</p>
    <button className="pay-action" onClick={vm.confirm}>Confirm payment</button>
    <button className="pay-action secondary" onClick={() => vm.setReview(false)}>Go back</button>
  </dialog>;
}

function Settlement({ data, path, receipt, busy }) {
  return <section className="pay-funds">
    <div className="pay-title"><CheckCircle2/><h2>Wallet payment confirmed</h2></div>
    <dl>
      <div><dt>Amount paid</dt><dd>{price(data.amount)}</dd></div>
      <div><dt>Paid on (Colombo)</dt><dd>{date.format(data.paidAt)}</dd></div>
      <div><dt>Payment ID</dt><dd>{data.paymentId}</dd></div>
      {receipt && <div><dt>Wallet debit ID</dt><dd>{data.debitId}</dd></div>}
    </dl>
    {data.state === 'refunding' && <p role="status">Wallet refund processing</p>}
    {data.state === 'paid' && data.orderStatus === 'rejected' && <p>Refund status unavailable.</p>}
    {data.state === 'credited' && <dl>
      <div className="pay-total"><dt>Credited to FitPod Wallet</dt><dd>{price(data.credit)}</dd></div>
      <div><dt>Credited on (Colombo)</dt><dd>{date.format(data.creditedAt)}</dd></div>
      <div><dt>Refund ID</dt><dd>{data.refundId}</dd></div>
      {receipt && <div><dt>Wallet credit ID</dt><dd>{data.creditId}</dd></div>}
    </dl>}
    {receipt ? <button className="pay-action" disabled={busy} onClick={() => window.print()}>
      <Printer size={18}/> Print / Save as PDF</button>
      : <Link className="pay-action" to={path + '/receipt'}>View receipt</Link>}
  </section>;
}

function Payment({ id, screen }) {
  const { mobile } = useOutletContext();
  const vm = useCafePayment(id, screen);
  const { data, phase, notice } = vm;
  const { state } = data;
  const path = paymentPath(id);
  const receipt = screen === 'receipt' && Boolean(data.paymentId);
  const busy = Boolean(phase);
  const funds = ['ready', 'balance', 'short'].includes(state);
  const back = screen !== 'checkout' && path ? path : '/wallet';
  const status = phase || messages[state];
  return <main className={'booking-pay cafe-pay' + (mobile ? ' pay-phone' : '') + (receipt ? ' cafe-print' : '')}>
    <Link className="pay-back" to={back}><ArrowLeft size={16}/>{back === '/wallet' ? 'Wallet' : 'Café payment'}</Link>
    <header><h1>{receipt ? 'Café payment receipt' : screen === 'confirmation' && data.paymentId
      ? 'Payment confirmation' : 'Café payment'}<span>.</span></h1></header>
    <div className="pay-panels" aria-busy={busy}>
      {state === 'loading' && <section className="pay-session" aria-hidden="true">
        <div className="pay-title"><Coffee/><h2>Café order</h2></div>
        <div className="cafe-placeholder"/>
      </section>}
      {data.id && <section className="pay-session">
        <div className="pay-title"><Coffee/><h2>Café order</h2></div>
        <dl>
          <div><dt>Order ID</dt><dd>{data.id}</dd></div>
          <div><dt>Order status</dt><dd>{data.orderStatus}</dd></div>
          <div className="pay-total"><dt>Order total</dt><dd>{price(data.amount)}</dd></div>
        </dl>
      </section>}
      {data.paymentId ? <Settlement data={data} path={path} receipt={receipt} busy={busy}/> :
        <section className="pay-funds">
          <div className="pay-title"><Wallet/><h2>FitPod Wallet</h2></div>
          {funds && <dl>
            <div><dt>Available balance</dt><dd>{price(data.balance)}</dd></div>
            {state === 'short' && <div><dt>Additional amount required</dt><dd>{price(data.amount - data.balance)}</dd></div>}
          </dl>}
          {state === 'loading' && <div className="cafe-placeholder" aria-hidden="true"/>}
          <div role="status">{status && <p>{status}</p>}{notice && <p>{notice}</p>}
            {data.failed && <p>The last payment attempt failed.</p>}</div>
          {state === 'disabled' && <p>You can check your Wallet while Café payments are unavailable.</p>}
          {state === 'short' && !busy && <>
            <p>Adding money does not pay this order. Return to review and confirm payment separately.</p>
            <Link className="pay-action" to={'/wallet?cafeOrderId=' + id}><Plus size={18}/> Add Money</Link>
          </>}
          {state === 'ready' && <button className="pay-action" disabled={busy}
            onClick={() => vm.setReview(true)}>Pay {price(data.amount)}</button>}
        </section>}
    </div>
    {!['disabled', 'loading', 'denied'].includes(state) && <button className="pay-action secondary"
      disabled={busy} onClick={vm.refresh}>Check status again</button>}
    {vm.review && !busy && state === 'ready' && <Review vm={vm}/>}
  </main>;
}

export default function CafePayment({ screen = 'checkout' }) {
  const { orderId } = useParams();
  return <Payment key={screen + orderId} id={orderId} screen={screen}/>;
}
