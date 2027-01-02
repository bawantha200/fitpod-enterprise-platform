import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, ArrowDownLeft, ChevronDown, Search, RefreshCw } from 'lucide-react';
import { HISTORY_LIMIT } from '../../wallet/models/activity';
import { price } from '../models/checkout';
import { filterHistory } from '../models/history';
import usePaymentHistory from '../viewmodels/usePaymentHistory';
import './history.css';
import TopupDetails from '../../wallet/views/TopupDetails';

const initial = { search: '', status: '', from: '', to: '' };
const dates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone:'Asia/Colombo' });
const statusText = value => value ? value[0].toUpperCase() + value.slice(1) : 'Unavailable';

function Entry({ item }) {
  const { kind, time, status, amount, booking, reference } = item;
  const refund = kind === 'Booking refund';
  const Icon = refund || !booking ? ArrowDownLeft : ArrowUpRight;
  return <details className="ph-entry">
    <summary>
      <span className="ph-icon"><Icon size={19}/></span>
      <span><strong>{kind}</strong><small>{time === null ? 'Date unavailable' : dates.format(time)}</small></span>
      <span className="ph-value"><strong>{price(amount)}</strong>
        <small data-status={status}>{statusText(status)}</small></span>
      <ChevronDown size={16}/>
    </summary>
    <dl>
      <div><dt>Payment reference</dt><dd>{reference || 'Not available'}</dd></div>
      <div><dt>{refund ? 'Destination' : 'Payment method'}</dt>
        <dd>{refund || kind === 'Wallet booking' ? 'FitPod Wallet' : 'PayHere'}</dd></div>

      {booking && <div><dt>Booking ID</dt><dd>{booking}</dd></div>}
    </dl>
    {kind === 'Wallet top-up' && <TopupDetails orderId={reference}/>}
    {booking && <div className="ph-links">
      <Link to={'/customer/bookings/' + booking}>View booking</Link>
      {status === 'success' && <Link to={'/customer/bookings/' + booking + '/receipt'}>View receipt</Link>}
    </div>}
  </details>;
}

function Results({ items, topups }) {
  const [filters, setFilters] = useState(initial);
  const [limit, setLimit] = useState(10);
  const records = items.filter(item => topups === !item.booking);
  const field = key => ({ value: filters[key], onChange: e => {
    setFilters({ ...filters, [key]: e.target.value });
    setLimit(10);
  } });
  const invalid = filters.to && filters.from > filters.to;
  const matches = filterHistory(records, filters);
  return <>
    <div className="ph-filters">
      <label>Search<small className="ph-input"><Search size={16}/>
        <input type="search" placeholder={topups ? 'Reference' : 'Reference or booking ID'} {...field('search')}/>
      </small></label>
      <label>Status<select {...field('status')}><option value="">All statuses</option>
        {[...new Set(records.map(item => item.status || 'unavailable'))].map(s =>
          <option key={s} value={s}>{statusText(s)}</option>)}</select></label>
      <label>From<input type="date" {...field('from')}/></label>
      <label>To<input type="date" {...field('to')}/></label>
    </div>
    <div className="ph-tools"><span role="status">{invalid ? 'Choose an end date on or after the start date.'
      : matches.length + (matches.length === 1 ? ' record' : ' records') + ' in this feed'}</span>
      <button onClick={() => { setFilters(initial); setLimit(10); }}>Clear filters</button></div>
    {!invalid && (matches.length ? <>
      {matches.slice(0, limit).map(item => <Entry key={items.indexOf(item)} item={item}/>)}
      {matches.length > limit && <button className="ph-more" onClick={() => setLimit(limit + 10)}>Show more</button>}
    </> : <p className="ph-message">{records.length ? 'No matching records. Try changing your filters.'
      : 'No identifiable ' + (topups ? 'top-ups' : 'booking payments') + ' in the available history.'}</p>)}
  </>;
}

export default function PaymentHistory() {
  const [params] = useSearchParams();
  const topups = params.get('view') === 'topups';
  const { phase, items, retry } = usePaymentHistory();
  return <main className="ph-page">
    <Link className="ph-back" to="/wallet"><ArrowLeft size={16}/> Wallet</Link>
    <div className="ph-heading">
      <h1>Payment history</h1>
      <button disabled={phase === 'loading'} onClick={retry} aria-label="Refresh history"><RefreshCw size={17}/></button>
    </div>
    <div role="navigation" className="ph-switch" aria-label="Payment history">
      <Link to="/wallet/history" aria-current={!topups ? 'page' : undefined}>Booking payments</Link>
      <Link to="/wallet/history?view=topups" aria-current={topups ? 'page' : undefined}>Top-ups</Link>
    </div>
    <p className="ph-note">History loads in batches of {HISTORY_LIMIT}. Pending attempts are not posted Wallet credits. Times shown in Colombo.</p>
    <section className="ph-panel" aria-label={topups ? 'Top-up history' : 'Booking payment history'}>
      {phase === 'loading' ? <p role="status" className="ph-message">Loading payment history…</p>
        : phase === 'ready' ? <Results key={String(topups)} items={items} topups={topups}/>
          : <div role="alert" className="ph-message">
            <p>{phase === 'timeout' ? 'History request timed out.' : 'Payment history is unavailable.'}</p>
            <button onClick={retry}>Try again</button>
          </div>}
    </section>
  </main>;
}
