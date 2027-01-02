import { useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { bookingDatePresets, bookingDateTypes } from '../../models/bookingExport.js';
import { bookingDateRange, defaultFilters } from '../../models/bookingQueries.js';
import { bookingStatuses, bookingTypes, paymentMethods, paymentStatuses } from '../../models/bookingModel.js';

const field = 'h-10 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 text-sm text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-adm-lime';
const action = 'inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-adm-lime';

const options = (mapping, all) => [['all', all], ...Object.entries(mapping).map(([key, value]) => [key, value.label ?? value])];
const ranges = [['all', 'All dates'], ...bookingDatePresets];
const selects = [
  ['dateType', 'Date type', bookingDateTypes],
  ['dateRange', 'Date range', ranges],
  ['status', 'Booking status', options(bookingStatuses, 'All statuses')],
  ['bookingType', 'Booking type', options(bookingTypes, 'All types')],
  ['paymentStatus', 'Booking payment status', options(Object.fromEntries(
    ['PENDING', 'PARTIAL', 'COMPLETED', 'FAILED'].map(status => [status, paymentStatuses[status]])), 'All payment statuses')],
  ['paymentOutcome', 'Payment attempt outcome', options(Object.fromEntries(
    ['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'EXPIRED'].map(status => [status, paymentStatuses[status]])), 'All attempt outcomes')],
  ['paymentMethod', 'Payment method', [['all', 'All methods'], ['WALLET', paymentMethods.WALLET], ['PAYHERE', paymentMethods.PAYHERE]]],
];

function Choice({ choices, value, onChange, label }) {
  return <select aria-label={label} className={field} value={value} onChange={event => onChange(event.target.value)}>
    {choices.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </select>;
}

function AdvancedFilters({ filters, range, onApply, onReset }) {
  const [draft, setDraft] = useState(() => ({ ...filters, dateRange: range ?? filters.dateRange }));
  const [error, setError] = useState(null);
  function update(name, value) {
    setDraft(previous => ({ ...previous, [name]: value }));
    setError(null);
  }
  function submit(event) {
    event.preventDefault();
    const { error } = bookingDateRange(draft, Date.now());
    if (error) { setError(error); return; }
    onApply(Object.fromEntries([...selects.map(([name]) => name), 'startDate', 'endDate'].map(name => [name, draft[name]])));
  }
  return <form id="booking-filter-controls" onSubmit={submit} className="space-y-4 border-t border-adm-line pt-4">
    <h3 className="text-sm font-semibold">Advanced Filters</h3>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {selects.map(([name, label, choices]) => <label key={name} className="grid min-w-0 gap-1.5 text-xs text-adm-muted">
        {label}<Choice label={label} choices={choices} value={draft[name]} onChange={value => update(name, value)} />
      </label>)}
      {draft.dateRange === 'custom' && ['startDate', 'endDate'].map(name => <label key={name} className="grid gap-1.5 text-xs text-adm-muted">
        {name === 'startDate' ? 'Start date' : 'End date'}
        <input type="date" className={field} value={draft[name]} aria-invalid={Boolean(error)}
          onChange={event => update(name, event.target.value)} />
      </label>)}
    </div>
    {error && <p role="alert" className="text-sm text-adm-red">{error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" className={action + ' border border-adm-line text-adm-muted hover:text-white'} onClick={onReset}>Clear All</button>
      <button type="submit" className={action + ' bg-adm-lime text-black'}>Apply Filters</button>
    </div>
  </form>;
}

export default function BookingFilters({ filters, dateError, onFilterChange, onApply, onReset }) {
  const [panel, setPanel] = useState(null);
  const expanded = panel !== null;
  const chips = selects.filter(([name]) => filters[name] !== defaultFilters[name] &&
    (name !== 'dateType' || filters.dateRange !== 'all'));
  if (filters.search.trim()) chips.unshift(['search', 'Search', [[filters.search, filters.search]]]);
  return (
    <section aria-label="Search and filters" className="space-y-3 rounded-xl border border-adm-line bg-adm-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 basis-full sm:basis-56 sm:grow">
          <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-3 text-adm-muted" />
          <input type="search" aria-label="Search by booking ID, customer name or email" placeholder="Search booking ID, customer name or email"
            value={filters.search} maxLength={200} onChange={event => onFilterChange('search', event.target.value)} className={field + ' pl-9'} />
        </label>
        <div className="min-w-0 flex-1 sm:max-w-48">
          <Choice label="Quick date range" choices={ranges} value={filters.dateRange}
            onChange={value => {
              if (value === 'custom') setPanel('custom');
              else {
                onFilterChange('dateRange', value);
                setPanel(null);
              }
            }} />
        </div>
        <button type="button" aria-expanded={expanded} aria-controls="booking-filter-controls"
          className={action + ' border border-adm-line bg-adm-chip ' + (expanded ? 'text-adm-lime' : 'text-white')}
          onClick={() => setPanel(expanded ? null : '')}><SlidersHorizontal aria-hidden="true" size={16} /> Filters</button>
      </div>
      {dateError && !expanded && <p role="alert" className="text-sm text-adm-red">{dateError}</p>}
      {expanded ? <AdvancedFilters key={panel + filters.status} filters={filters} range={panel || undefined}
        onApply={values => { onApply(values); setPanel(null); }} onReset={() => { onReset(); setPanel(null); }} /> :
        chips.length > 0 && <ul aria-label="Active filters" className="flex flex-wrap gap-1.5">
          {chips.map(([name, label, choices]) => {
            const value = name === 'dateRange' && filters.dateRange === 'custom'
              ? filters.startDate + ' – ' + filters.endDate : choices.find(([key]) => key === filters[name])?.[1];
            return <li key={name}><button type="button" aria-label={`Remove ${label.toLowerCase()} filter`}
              onClick={() => onFilterChange(name, defaultFilters[name])}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-adm-lime/20 bg-adm-lime/8 px-2.5 text-xs text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime">
              <span className="max-w-48 truncate">{value}</span><X aria-hidden="true" size={12} />
            </button></li>;
          })}
          <li><button type="button" onClick={onReset} className="min-h-8 px-2 text-xs text-adm-muted hover:text-white">Clear All</button></li>
        </ul>}
    </section>
  );
}
