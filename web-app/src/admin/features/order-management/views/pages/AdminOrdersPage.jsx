/**
 * AdminOrdersPage.jsx  (View)
 * ------------------------------------------------------------------
 * Administrator: every cafe order, in any status (VIEW ONLY - staff
 * are the ones who accept orders and move them along).
 * Covers the use cases: Manage All Cafe Orders, Search Cafe Orders,
 * Filter Orders and View Order Summary (summary numbers at the top
 * and the details panel for one order).
 * All logic is in useAllOrdersViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import { RefreshCw, Search } from 'lucide-react';
import useAllOrdersViewModel, { ORDER_STATUS_FILTERS } from '../../viewmodels/useAllOrdersViewModel';
import FilterChip from '../../../../../shared/components/FilterChip';
import OrderDetailsPanel from '../../../../../shared/components/cafe/OrderDetailsPanel';
import OrdersTable from '../../../../../shared/components/cafe/OrdersTable';
import { cafeTheme } from '../../../../../shared/constants/cafeTheme';
import { ORDER_SOURCE_FILTERS } from '../../../../../shared/models/cafe/cafeOrderFilters';

export default function AdminOrdersPage() {
  const vm = useAllOrdersViewModel();

  const summaryCards = [
    { label: 'Orders on page', value: vm.summary.total },
    { label: 'In progress', value: vm.summary.inProgress },
    { label: 'Completed', value: vm.summary.completed },
    { label: 'Rejected or cancelled', value: vm.summary.notFulfilled },
  ];

  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white md:text-3xl">All Cafe Orders</h1>
          <p className={`${cafeTheme.muted} mt-1`}>Every cafe order, newest first. Cafe staff update the order statuses.</p>
        </div>
        <button type="button" className={cafeTheme.buttonGhost} onClick={vm.reload} disabled={vm.isLoading}>
          <RefreshCw size={16} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Summary numbers */}
      {!vm.isLoading && !vm.loadError && (
        <>
        <p className={`${cafeTheme.muted} mt-5`}>Counts and text search apply to the currently loaded page.</p>
        <dl aria-label="Current page order summary" className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {summaryCards.map((card) => (
            <div key={card.label} className={`${cafeTheme.card} p-4`}>
              <dt className="text-xs text-[#a0a0a0]">{card.label}</dt>
              <dd className="mt-1 text-2xl font-bold">{card.value}</dd>
            </div>
          ))}
        </dl>
        </>
      )}

      {/* Search and filters */}
      <div className="relative mt-6 max-w-md">
        <label htmlFor="orders-search" className="sr-only">
          Search by order number or customer name
        </label>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#a0a0a0]" />
        <input
          id="orders-search"
          type="search"
          value={vm.searchText}
          onChange={(event) => vm.setSearchText(event.target.value)}
          placeholder="Search by order number or customer"
          className={`${cafeTheme.input} pl-9`}
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {ORDER_STATUS_FILTERS.map((filter) => (
          <FilterChip
            key={filter.key}
            label={filter.label}
            isActive={vm.statusFilterKey === filter.key}
            onClick={() => vm.setStatusFilterKey(filter.key)}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Filter by order type">
        {ORDER_SOURCE_FILTERS.map((filter) => (
          <FilterChip
            key={filter.key}
            label={filter.label}
            isActive={vm.sourceFilterKey === filter.key}
            onClick={() => vm.setSourceFilterKey(filter.key)}
          />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs text-[#a0a0a0]">From date<input aria-label="From date" type="date" value={vm.fromDate} onChange={(event) => vm.setFromDate(event.target.value)} className={`${cafeTheme.input} mt-1`} /></label>
        <label className="text-xs text-[#a0a0a0]">To date<input aria-label="To date" type="date" value={vm.toDate} onChange={(event) => vm.setToDate(event.target.value)} className={`${cafeTheme.input} mt-1`} /></label>
      </div>

      {/* Results */}
      <div className="mt-6">
        {vm.isLoading ? (
          <p className={cafeTheme.muted}>Loading orders...</p>
        ) : vm.loadError ? (
          <div className={`${cafeTheme.card} max-w-md p-6`}>
            <p role="alert" className="text-sm text-[#ff6b6b]">{vm.loadError}</p>
            <button type="button" className={`${cafeTheme.buttonPrimary} mt-4`} onClick={vm.reload}>
              Try again
            </button>
          </div>
        ) : vm.visibleOrders.length === 0 ? (
          <div>
            <p className={cafeTheme.muted}>
              {vm.hasActiveFilters ? 'No orders match your search or filters.' : 'There are no orders yet.'}
            </p>
            {vm.hasActiveFilters && (
              <button type="button" className={`${cafeTheme.buttonGhost} mt-3`} onClick={vm.resetFilters}>
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            <p className={`${cafeTheme.muted} mb-3`} aria-live="polite">
              Showing {vm.visibleOrders.length} orders on this page
            </p>
            <OrdersTable
              orders={vm.visibleOrders}
              caption="All cafe orders"
              dateLabel="Placed"
              getDate={(order) => order.createdAt}
              onViewDetails={vm.openDetails}
            />
            <div className="mt-4 flex items-center justify-between">
              <button type="button" className={cafeTheme.buttonGhost} onClick={vm.previousPage} disabled={!vm.hasPreviousPage || vm.isLoading}>Previous</button>
              <span className={cafeTheme.muted}>Page {Math.floor(vm.offset / 100) + 1}</span>
              <button type="button" className={cafeTheme.buttonGhost} onClick={vm.nextPage} disabled={!vm.hasNextPage || vm.isLoading}>Next</button>
            </div>
          </>
        )}
      </div>

      {vm.hasSelectedOrder && <OrderDetailsPanel order={vm.selectedOrder} onClose={vm.closeDetails} isLoading={vm.detailsLoading} error={vm.detailsError} onRetry={vm.reloadDetails} />}
    </section>
  );
}
