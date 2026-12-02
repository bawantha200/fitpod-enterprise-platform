
import { Download, Search } from 'lucide-react';

import useBookingManagement from '../../viewmodels/useBookingManagement';

import {
  statusOptions,
  typeOptions,
  paymentOptions,
  paymentDisplay
} from '../../models/bookingModel';

import StatusPill from '../components/StatusPill';

import {
  SelectedGroupDetails,
  CalendarOverview
} from '../components/BookingExtras';


const fieldClass =
  'h-10 w-full rounded-lg border border-adm-line bg-adm-chip px-3 text-sm text-white outline-none focus:border-adm-lime [color-scheme:dark]';

const formatDate = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC'
  });

const typeLabel = (b) =>
  b.type === 'group' ? `Group · ${b.participants}` : 'Individual';


function BookingManagementPage() {

  const {
    bookings,
    filteredBookings,
    filters,
    updateFilter,
    resetFilters,
    selectedId,
    setSelectedId
  } = useBookingManagement();


  // Get selected booking details
  const selectedBooking =
    filteredBookings.find((booking) => booking.id === selectedId) ||
    filteredBookings[0] ||
    null;


  return (

    <div className="space-y-5">

      {/* Heading + Export Button */}

      <div className="flex flex-wrap items-center justify-between gap-4">

        <div>
          <h2 className="text-3xl font-bold">
            Keep every session in sync.
          </h2>

          <p className="mt-1 text-sm text-adm-muted">
            Manage individual and group reservations for FitPod Colombo, your only physical pod.
          </p>
        </div>

        <button className="flex items-center gap-2 rounded-lg border border-adm-line bg-adm-chip px-4 py-2.5 text-sm font-semibold hover:border-adm-lime">
          <Download size={16} />
          Export bookings
        </button>

      </div>


      {/* Filters */}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">

        {/* Search */}

        <label className="block">

          <span className="mb-1.5 block text-xs text-adm-muted">
            Booking ID / customer
          </span>

          <div className="relative">

            <input
              type="text"
              placeholder="Search reservations"
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              className={`${fieldClass} pr-9`}
            />

            <Search
              size={16}
              className="pointer-events-none absolute right-3 top-3 text-adm-muted"
            />

          </div>

        </label>


        {/* Date Filter */}

        <label className="block">

          <span className="mb-1.5 block text-xs text-adm-muted">
            Date
          </span>

          <input
            type="date"
            value={filters.date}
            onChange={(e) => updateFilter('date', e.target.value)}
            className={fieldClass}
          />

        </label>


        {/* Status Filter */}

        <label className="block">

          <span className="mb-1.5 block text-xs text-adm-muted">
            Status
          </span>

          <select
            value={filters.status}
            onChange={(e) => updateFilter('status', e.target.value)}
            className={fieldClass}
          >

            {statusOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}

          </select>

        </label>


        {/* Type Filter */}

        <label className="block">

          <span className="mb-1.5 block text-xs text-adm-muted">
            Type
          </span>

          <select
            value={filters.type}
            onChange={(e) => updateFilter('type', e.target.value)}
            className={fieldClass}
          >

            {typeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}

          </select>

        </label>


        {/* Payment Filter */}

        <label className="block">

          <span className="mb-1.5 block text-xs text-adm-muted">
            Payment
          </span>

          <select
            value={filters.payment}
            onChange={(e) => updateFilter('payment', e.target.value)}
            className={fieldClass}
          >

            {paymentOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}

          </select>

        </label>

      </div>


      
{/* Main Booking Layout */}

<div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(280px,0.8fr)]">

  {/* Left Side */}

  <div className="min-w-0 space-y-3">

    {/* Reservations Table */}

    <section className="rounded-xl border border-adm-line bg-adm-card p-3">

      <div className="mb-3 flex items-center justify-between">

        <h3 className="text-sm font-semibold">
          Reservations
        </h3>

        <p className="text-[10px] text-adm-muted">
          {filteredBookings.length} shown · {bookings.length} total
        </p>

      </div>

      <div className="overflow-x-auto">

        <table className="w-full min-w-[600px] text-left text-xs">

          <thead>
            <tr className="bg-adm-chip text-[10px] text-adm-muted">

              <th className="rounded-l-lg px-3 py-2.5">Booking / customer</th>
              <th className="px-3 py-2.5">Date / time</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5">Total</th>
              <th className="px-3 py-2.5">Payment</th>
              <th className="rounded-r-lg px-3 py-2.5">Action</th>

            </tr>
          </thead>

          <tbody>

            {filteredBookings.map((b) => (

              <tr
                key={b.id}
                className={`border-b border-adm-line ${
                  selectedBooking?.id === b.id ? 'bg-white/5' : ''
                }`}
              >

                <td className="px-3 py-3">

                  <p className="font-semibold text-white">{b.id}</p>
                  <p className="text-[10px] text-adm-muted">{b.customer}</p>

                </td>

                <td className="whitespace-nowrap px-3 py-3 text-[10px] text-adm-muted">
                  {formatDate(b.date)} · {b.start}–{b.end}
                </td>

                <td className="px-3 py-3 text-[10px] text-adm-muted">
                  {typeLabel(b)}
                </td>

                <td className="whitespace-nowrap px-3 py-3 text-[10px] text-adm-muted">
                  LKR {b.total.toLocaleString()}
                </td>

                <td className="px-3 py-3">

                  <StatusPill tone={paymentDisplay[b.payment].tone}>
                    {paymentDisplay[b.payment].label}
                  </StatusPill>

                </td>

                <td className="px-3 py-3">

                  <button
                    onClick={() => setSelectedId(b.id)}
                    className="whitespace-nowrap text-[10px] font-semibold text-adm-lime hover:underline"
                  >
                    {b.status === 'confirmed' ? 'Manage' : 'View'} ↗
                  </button>

                </td>

              </tr>

            ))}

          </tbody>

        </table>

        {filteredBookings.length === 0 && (

          <div className="py-8 text-center">

            <p className="text-xs text-adm-muted">
              No reservations match these filters.
            </p>

            <button
              onClick={resetFilters}
              className="mt-2 text-xs text-adm-lime hover:underline"
            >
              Clear filters
            </button>

          </div>

        )}

      </div>

    </section>


    {/* Selected Group Details */}

    <SelectedGroupDetails booking={selectedBooking} />

  </div>


  {/* Right Side - Calendar */}

  <div className="min-w-0">

    <CalendarOverview
      bookings={bookings}
      selectedDate={filters.date}
      onDateSelect={(date) => updateFilter('date', date)}
    />

  </div>

</div>

      </div>
);

}

export default BookingManagementPage;
