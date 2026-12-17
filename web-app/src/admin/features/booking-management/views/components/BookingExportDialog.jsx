import { Download, X } from 'lucide-react';
import { BOOKING_TIME_ZONE, formatDate, localTimestamp } from '../../models/bookingDates.js';
import { bookingDatePresets, bookingDateTypes } from '../../models/bookingExport.js';
import AdminDialog from '../../../../../shared/components/Dialog';
import BookingNotice from './BookingNotice';

const fieldClass = 'mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 text-base text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-adm-lime sm:text-sm';
const labelClass = 'min-w-0 text-sm font-medium';
const actionClass = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:opacity-45';

function BookingExportDialog({ report, selection, exporting, downloadError, dismiss, update, confirm }) {
  const { start, end, preview, error } = report;
  const count = preview.data?.matchingCount;
  const dateLabel = (date) => formatDate(localTimestamp(date));
  const rangeLabel = !start ? 'Unavailable' : start === end
    ? dateLabel(start) : dateLabel(start) + ' – ' + dateLabel(end);
  return (
    <AdminDialog
      id="booking-export-dialog"
      labelledBy="booking-export-title"
      describedBy="booking-export-subtitle"
      onDismiss={dismiss}
      dismissible={!exporting}
      className="inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] overflow-y-hidden rounded-xl sm:max-w-lg"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col rounded-xl border border-adm-line bg-adm-card">
        <header className="flex items-start justify-between gap-2 border-b border-adm-line p-4 sm:p-5">
          <div className="min-w-0">
            <h3 id="booking-export-title" className="text-xl font-bold">Export Bookings</h3>
            <p id="booking-export-subtitle" className="mt-1 text-sm text-adm-muted">Select the date range for your booking report.</p>
          </div>
          <button type="button" aria-label="Close export dialog" disabled={exporting} onClick={dismiss} className={actionClass + ' size-11 shrink-0 border border-adm-line px-0 hover:bg-adm-chip'}>
            <X aria-hidden="true" size={19} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              Export Date Type
              <select data-dialog-focus value={selection.dateType} disabled={exporting} onChange={(event) => update('dateType', event.target.value)} className={fieldClass}>
                {bookingDateTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Date Range
              <select value={selection.dateRange} disabled={exporting} onChange={(event) => update('dateRange', event.target.value)} className={fieldClass}>
                {bookingDatePresets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {selection.dateRange === 'custom' && [['startDate', 'From Date'], ['endDate', 'To Date']].map(([name, label]) => (
              <label key={name} className={labelClass}>
                {label}
                <input
                  type="date"
                  className={fieldClass}
                  value={selection[name]}
                  disabled={exporting}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'booking-export-date-error' : undefined}
                  onChange={(event) => update(name, event.target.value)}
                />
              </label>
            ))}
          </div>
          {error && <p id="booking-export-date-error" role="alert" className="text-sm text-adm-red">{error}</p>}
          <section aria-labelledby="booking-export-preview" className="rounded-lg border border-adm-line bg-adm-chip/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 id="booking-export-preview" className="text-sm font-semibold">Export Preview</h4>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <dt className="text-adm-muted">Date type</dt><dd>{report.dateType ?? 'Unavailable'}</dd>
              <dt className="text-adm-muted">Date range</dt><dd>{rangeLabel}</dd>
              <dt className="text-adm-muted">Matching bookings</dt><dd aria-live="polite">{count ?? 'Unavailable'}</dd>
              <dt className="text-adm-muted">File format</dt><dd>CSV</dd>
              <dt className="text-adm-muted">Timezone</dt><dd>{BOOKING_TIME_ZONE}</dd>
            </dl>
          </section>
          <BookingNotice resource={preview} label="export preview" />
          <p className="text-sm text-adm-muted">The report includes all bookings in the selected date range, regardless of reservation table filters or pagination.</p>
          {count === 0 && <p role="status" className="text-sm text-adm-orange">No bookings match this date range.</p>}
          {count > 0 && !preview.data.exportable && <p role="status" className="text-sm text-adm-orange">This range exceeds the {preview.data.maxRows.toLocaleString()} booking limit. Choose a smaller range.</p>}
          {downloadError && <p role="alert" className="text-sm text-adm-red">{downloadError}</p>}
        </div>
        <footer className="flex flex-wrap justify-end gap-2 border-t border-adm-line p-4 sm:px-5">
          <button type="button" disabled={exporting} onClick={dismiss} className={actionClass + ' border border-adm-line hover:bg-adm-chip'}>Cancel</button>
          <button type="button" disabled={!count || !preview.data?.exportable || exporting} onClick={confirm} className={actionClass + ' bg-adm-lime font-bold text-black hover:bg-adm-lime/85'}>
            <Download aria-hidden="true" size={16} />
            {exporting ? 'Exporting…' : 'Confirm & Export'}
          </button>
        </footer>
      </div>
    </AdminDialog>
  );
}

export default BookingExportDialog;
