import { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { bookingDatePresets, bookingDateTypes } from '../../models/bookingExport.js';
import { bookingStatuses, bookingTypes, paymentMethods, paymentStatuses } from '../../models/bookingModel.js';

const fieldClass = 'h-10 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 text-sm text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-adm-lime';
const labelClass = 'mb-1.5 block text-xs font-medium text-adm-muted';

const options = (mapping, all) => [
  ['all', all],
  ...Object.entries(mapping).map(([value, display]) => [value, display.label ?? display]),
];

const selectFields = [
  ['dateType', 'Date type', bookingDateTypes],
  ['dateRange', 'Date range', [['all', 'All Dates'], ...bookingDatePresets]],
  ['status', 'Booking status', options(bookingStatuses, 'All statuses')],
  ['bookingType', 'Booking type', options(bookingTypes, 'All types')],
  ['paymentStatus', 'Payment status', options(paymentStatuses, 'All payment statuses')],
  ['paymentMethod', 'Payment method', [['all', 'All methods'], ['WALLET', paymentMethods.WALLET], ['PAYHERE', paymentMethods.PAYHERE]]],
];

function BookingFilters({ filters, dateError, onFilterChange, onReset }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section aria-labelledby="booking-filters" className="rounded-xl border border-adm-line bg-adm-card p-4">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 md:mb-3">
        <h3 id="booking-filters" className="text-sm font-semibold">
          <span className="hidden md:inline">Search and filters</span>
          <button type="button" aria-expanded={expanded} aria-controls="booking-filter-controls" onClick={() => setExpanded(!expanded)} className="flex min-h-11 items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-adm-lime md:hidden">
            Search and filters
            <ChevronDown aria-hidden="true" size={16} className={expanded ? 'rotate-180 text-adm-lime' : 'text-adm-muted'} />
          </button>
        </h3>
        <button type="button" onClick={onReset} className={`min-h-9 rounded text-xs font-semibold text-adm-lime hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 ${expanded ? '' : 'hidden md:inline-block'}`}>
          Clear All Filters
        </button>
      </div>
      <div id="booking-filter-controls" className={`gap-3 sm:grid-cols-2 lg:grid-cols-4 ${expanded ? 'mt-3 grid md:mt-0' : 'hidden md:grid'}`}>
        <label className="min-w-0 sm:col-span-2">
          <span className={labelClass}>Booking ID, customer name, or email</span>
          <div className="relative">
            <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-3 text-adm-muted" />
            <input
              type="search"
              placeholder="Search reservations"
              maxLength={200}
              value={filters.search}
              onChange={(event) => onFilterChange('search', event.target.value)}
              className={fieldClass + ' pl-9'}
            />
          </div>
        </label>
        {selectFields.map(([name, label, choices]) => (
          <label key={name} className="min-w-0">
            <span className={labelClass}>{label}</span>
            <select className={fieldClass} value={filters[name]} onChange={(event) => onFilterChange(name, event.target.value)}>
              {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        ))}
        {filters.dateRange === 'custom' && (
          <>
            {['startDate', 'endDate'].map((name) => (
              <label key={name} className="min-w-0">
                <span className={labelClass}>{name === 'startDate' ? 'Start date' : 'End date'}</span>
                <input
                  type="date"
                  className={fieldClass}
                  value={filters[name]}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby={dateError ? 'booking-date-error' : undefined}
                  onChange={(event) => onFilterChange(name, event.target.value)}
                />
              </label>
            ))}
            {dateError && <p id="booking-date-error" role="alert" className="text-sm text-adm-red sm:col-span-2 lg:col-span-4">{dateError}</p>}
          </>
        )}
      </div>
    </section>
  );
}

export default BookingFilters;
