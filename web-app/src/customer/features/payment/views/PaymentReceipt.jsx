import { ArrowLeft, CheckCircle2, Printer, ReceiptText } from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { formatHistoryDate, formatHistoryTime, formatSessionRange, formatCompactDuration }
  from '../../bookings/models/bookingHistory';
import { price } from '../models/checkout';
import useReceipt from '../viewmodels/useReceipt';
import './receipt.css';

const missing = 'Not available';
const timestamp = value => value ? formatHistoryDate(value) + ' · ' + formatHistoryTime(value) : missing;

function Fields({ title, rows }) {
  return <section>
    <h2>{title}</h2>
    <dl>{rows.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value || missing}</dd></div>
    )}</dl>
  </section>;
}

function Document({ receipt: r }) {
  const session = r.start && r.end && Date.parse(r.end) > Date.parse(r.start);
  return <article className="pr-document" aria-label="Verified payment receipt">
    <div className="pr-summary">
      <div><span>{r.group ? 'Your share paid' : 'Amount paid'}</span>
        <strong>{price(r.amount)} <small>LKR</small></strong>
      </div>
      <span className="pr-paid"><CheckCircle2 size={18}/> Paid</span>
    </div>
    <Fields title="Payment details" rows={[
      ['Transaction reference', r.reference],
      ['Paid on', timestamp(r.paid)],
      ['Method', r.method === 'WALLET' ? 'FitPod Wallet' : 'PayHere'],
    ]}/>
    <Fields title={r.group ? 'Group booking' : 'Individual booking'} rows={[
      ['Booking reference', r.id], ['Pod', r.pod], ['Session date', formatHistoryDate(r.start)],
      ['Session time', session && formatSessionRange(r.start, r.end)],
      ['Duration', session && formatCompactDuration(r.start, r.end)],
    ]}/>
    {r.cancelled && <section className="pr-cancelled"><h2>Booking cancelled</h2>
      {r.refund ? <dl>
        <div><dt>{r.refund.card ? 'Refund to original payment method' : 'Credited to FitPod Wallet'}</dt><dd>{price(r.refund.amount)} LKR</dd></div>
        {r.refund.card && <div><dt>Refund status</dt><dd>{r.refund.status.replaceAll('_', ' ')}</dd></div>}
        {r.refund.credited && <div><dt>{r.refund.card ? 'Refund verified' : 'Credit date'}</dt><dd>{timestamp(r.refund.credited)}</dd></div>}
        <div><dt>Refund reference</dt><dd>{r.refund.reference}</dd></div>
      </dl> : <p>Refund information · {missing}</p>}
    </section>}
    <footer>All times are in Sri Lanka time (UTC+05:30).</footer>
  </article>;
}

export default function PaymentReceipt() {
  const { mobile } = useOutletContext();
  const { receipt, loading, denied, error, back, refresh } = useReceipt();
  return <main className={'payment-receipt' + (mobile ? ' pr-phone' : '')}>
    <Link className="pr-back" to={back}><ArrowLeft size={17}/> {denied ? 'My Bookings' : 'Booking details'}</Link>
    <header>
      <div><span className="pr-brand">FitPod</span><h1>Payment receipt</h1></div>
      {receipt && <button className="pr-print" onClick={() => window.print()}><Printer size={18}/>Print / Save as PDF</button>}
    </header>
    {receipt ? <Document receipt={receipt}/> :
      <section className="pr-state" role="status" aria-busy={loading}>
        <ReceiptText size={32}/>
        <h2>{loading ? 'Verifying your payment…' : 'Receipt unavailable'}</h2>
        {!loading && <>
          <p>{denied ? 'This booking is unavailable for your account.'
            : error ? 'We could not load your payment records. Check your connection and try again.'
              : 'We could not match a completed payment to your transaction history.'}</p>
          {!denied && <button onClick={refresh}>Check again</button>}
        </>}
      </section>}
  </main>;
}
