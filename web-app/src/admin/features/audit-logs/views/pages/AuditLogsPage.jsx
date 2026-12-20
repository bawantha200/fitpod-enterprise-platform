import {
  Search,
  Download,
  CalendarDays,
  ShieldCheck,
  FileClock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
} from 'lucide-react';

import useAuditLogs from '../../viewmodels/useAuditLogs';
import AdminScrollRegion from '../../../../components/AdminScrollRegion';

function ResultBadge({ result }) {
  const styles = {
    Success: 'bg-[#20301A] text-[#52D98B]',
    Denied: 'bg-[#341C20] text-[#FF646B]',
  };

  return (
    <span
      className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${
        styles[result] || 'bg-adm-chip text-adm-muted'
      }`}
    >
      ● {result}
    </span>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <div className="min-w-0 flex-1 space-y-2">
      <label className="text-xs text-adm-muted">{label}</label>

      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-full appearance-none rounded-lg border border-adm-line bg-adm-chip px-3 pr-9 text-sm text-white outline-none focus:border-adm-lime"
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>

        <ChevronDown
          size={15}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-adm-muted"
        />
      </div>
    </div>
  );
}

export default function AuditLogsPage() {
  const {
    search,
    actor,
    category,
    selectedDate,
    selectedEvent,
    filteredLogs,
    paginatedLogs,
    currentPage,
    totalPages,
    auditCategories,
    setSelectedEvent,
    updateSearch,
    updateActor,
    updateCategory,
    updateDate,
    changePage,
    exportLogs,
  } = useAuditLogs();

  const firstItem =
    filteredLogs.length === 0
      ? 0
      : (currentPage - 1) * 8 + 1;

  const lastItem = Math.min(currentPage * 8, filteredLogs.length);

  return (
    <div className="min-h-screen min-w-0 space-y-5 bg-black text-white xl:p-6">

      {/* Page Heading */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold sm:text-[28px]">
            A clear record of every action.
          </h1>

          <p className="mt-1 text-sm text-adm-muted">
            Trace booking, payment, inventory, account and simulated access
            events across FitPod.
          </p>
        </div>

        <button
          onClick={exportLogs}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-adm-line bg-adm-chip px-4 text-sm font-semibold text-white transition hover:border-adm-lime hover:text-adm-lime"
        >
          <Download size={16} />
          Export audit log
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">

        <div className="min-w-0 space-y-2">
          <label className="text-xs text-adm-muted">
            Search event / reference
          </label>

          <div className="flex h-10 items-center gap-2 rounded-lg border border-adm-line bg-adm-chip px-3 focus-within:border-adm-lime">
            <Search size={16} className="shrink-0 text-adm-muted" />

            <input
              type="text"
              value={search}
              onChange={(e) => updateSearch(e.target.value)}
              placeholder="Search logs"
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-adm-muted"
            />
          </div>
        </div>

        <div className="min-w-0 space-y-2">
          <label className="text-xs text-adm-muted">Date range</label>

          <div className="flex h-10 items-center gap-2 rounded-lg border border-adm-line bg-adm-chip px-3">
            <CalendarDays size={16} className="shrink-0 text-adm-muted" />

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => updateDate(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none [color-scheme:dark]"
            />
          </div>
        </div>

        <FilterSelect
          label="Actor"
          value={actor}
          onChange={updateActor}
          options={[
            'All users & system',
            'Amaya Fernando',
            'Nimal Perera',
            'Kasun Jayasuriya',
            'Ishara Silva',
            'Inventory service',
            'Payment service',
          ]}
        />

        <FilterSelect
          label="Event category"
          value={category}
          onChange={updateCategory}
          options={auditCategories}
        />
      </div>

      {/* Event Stream */}
      <section className="overflow-hidden rounded-xl border border-adm-line bg-adm-card p-4 sm:p-5">

        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Event stream</h2>

          <span className="text-xs text-adm-muted">
            Append-only · Asia/Colombo
          </span>
        </div>

        {/* Category Tabs */}
        <AdminScrollRegion label="Audit event categories" className="mb-4 flex w-full gap-1 rounded-lg bg-adm-side p-1">
          {auditCategories.map((item) => (
            <button
              key={item}
              onClick={() => updateCategory(item)}
              className={`shrink-0 rounded-md px-3 py-2 text-xs font-medium transition ${
                category === item
                  ? 'bg-adm-chip text-adm-lime'
                  : 'text-adm-muted hover:text-white'
              }`}
            >
              {item}
            </button>
          ))}
        </AdminScrollRegion>

        {/* Table */}
        <AdminScrollRegion label="Audit events table">
          <table className="w-full min-w-[950px] border-collapse text-left">

            <thead>
              <tr className="bg-adm-chip text-[11px] font-semibold text-adm-muted">
                <th className="rounded-l-lg px-3 py-3">Timestamp</th>
                <th className="px-3 py-3">Actor / role</th>
                <th className="px-3 py-3">Action</th>
                <th className="px-3 py-3">Reference</th>
                <th className="px-3 py-3">Details</th>
                <th className="rounded-r-lg px-3 py-3">Result</th>
              </tr>
            </thead>

            <tbody>
              {paginatedLogs.map((log) => (
                <tr
                  key={log.id}
                  onClick={() => setSelectedEvent(log)}
                  className={`cursor-pointer border-b border-adm-line text-xs transition hover:bg-adm-chip/60 ${
                    selectedEvent?.id === log.id ? 'bg-adm-chip/40' : ''
                  }`}
                >
                  <td className="whitespace-nowrap px-3 py-4 font-semibold text-white">
                    {new Date(`${log.date}T${log.time}`).toLocaleDateString(
                      'en-GB',
                      { day: '2-digit', month: 'short' }
                    )}
                    {' · '}
                    {log.time}
                  </td>

                  <td className="px-3 py-4">
                    <p className="font-medium text-white">{log.actor}</p>
                    <p className="mt-1 text-adm-muted">{log.role}</p>
                  </td>

                  <td className="px-3 py-4 text-adm-muted">
                    {log.action}
                  </td>

                  <td className="px-3 py-4 text-adm-muted">
                    {log.reference}
                  </td>

                  <td className="px-3 py-4 text-adm-muted">
                    {log.details}
                  </td>

                  <td className="px-3 py-4">
                    <ResultBadge result={log.result} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {paginatedLogs.length === 0 && (
            <div className="py-12 text-center">
              <Search size={25} className="mx-auto mb-2 text-adm-muted" />

              <p className="text-sm font-medium text-white">
                No audit events found
              </p>

              <p className="mt-1 text-xs text-adm-muted">
                Try changing your search or filters.
              </p>
            </div>
          )}
        </AdminScrollRegion>

        {/* Pagination */}
        <div className="mt-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-xs text-adm-muted">
            Showing {firstItem}–{lastItem} of {filteredLogs.length} events
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => changePage(currentPage - 1)}
              disabled={currentPage === 1}
              className="flex h-9 items-center gap-1 rounded-lg border border-adm-line bg-adm-chip px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={14} />
              Previous
            </button>

            <button className="h-9 min-w-9 rounded-lg bg-adm-lime px-3 text-xs font-bold text-black">
              {currentPage}
            </button>

            <button
              onClick={() => changePage(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="flex h-9 items-center gap-1 rounded-lg border border-adm-line bg-adm-chip px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </section>

      {/* Information Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">

        <div className="flex items-start gap-3 rounded-lg border border-adm-line bg-adm-chip p-4">
          <ShieldCheck size={19} className="mt-0.5 shrink-0 text-adm-muted" />

          <div>
            <h3 className="text-sm font-semibold text-adm-muted">
              Tamper-evident history
            </h3>

            <p className="mt-1 text-xs leading-5 text-adm-muted">
              Events retain actor, timestamp and reference. Sensitive card
              details and OTP values are never recorded.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-lg border border-adm-line bg-adm-chip p-4">
          <FileClock size={19} className="mt-0.5 shrink-0 text-adm-muted" />

          <div>
            <h3 className="text-sm font-semibold text-adm-muted">
              Selected event · {selectedEvent?.action || 'No event selected'}
            </h3>

            {selectedEvent ? (
              <p className="mt-1 text-xs leading-5 text-adm-muted">
                {selectedEvent.id}
                {selectedEvent.device && ` · Device ${selectedEvent.device}`}
                {selectedEvent.reason && ` · Reason ${selectedEvent.reason}`}
                {selectedEvent.category === 'Access' &&
                  ' · No physical door command was sent.'}
              </p>
            ) : (
              <p className="mt-1 text-xs text-adm-muted">
                Select an event from the table to view its details.
              </p>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
