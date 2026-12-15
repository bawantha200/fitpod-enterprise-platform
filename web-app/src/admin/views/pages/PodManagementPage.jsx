import usePodManagement from '../../viewmodels/usePodManagement';
import { podStatuses } from '../../models/podModel';

const inputClass = 'w-full min-w-0 bg-[#202020] border border-[#303030] rounded-lg px-3 py-3 text-sm outline-none focus:border-[#B6FF00]';
const labelClass = 'block text-xs text-neutral-400 mb-2';

function PodManagementPage() {
  const {
    filteredPods, selectedId, selectPod, selectedPod, search, statusFilter,
    updateSearch, updateStatusFilter, loading, error, success, refreshPods,
  } = usePodManagement();
  const status = selectedPod ? podStatuses[selectedPod.status] : null;

  return (
    <div className="w-full min-w-0 text-white">
      <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold sm:text-3xl">Pod management</h2>
          <p className="mt-2 text-sm text-neutral-400">View pod details, equipment, pricing and current status.</p>
        </div>
        <button type="button" onClick={refreshPods} disabled={loading} className="w-full rounded-lg border border-[#303030] bg-[#202020] px-4 py-3 text-sm font-semibold hover:bg-neutral-800 disabled:cursor-wait disabled:opacity-50 sm:w-auto">{loading ? 'Loading…' : 'Refresh pods'}</button>
      </div>

      {error && <div role="alert" className="mb-5 rounded-lg border border-red-900 bg-red-950/50 p-3 text-sm text-red-200">Could not load pod data: {error}</div>}
      {!error && success && <div role="status" className="mb-5 rounded-lg border border-green-900 bg-green-950/40 p-3 text-sm text-green-200">{success}</div>}

      {loading ? <div role="status" className="rounded-xl border border-[#303030] bg-[#171717] p-5 text-sm text-neutral-300">Loading pods…</div> : error ? null : (
        <>
          <div className="mb-5 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 md:items-end">
            <div className="min-w-0">
              <label htmlFor="pod-search" className={labelClass}>Search pods</label>
              <input id="pod-search" value={search} onChange={(event) => updateSearch(event.target.value)} placeholder="Name, location or ID" className={inputClass} />
            </div>
            <div className="min-w-0">
              <label htmlFor="pod-status-filter" className={labelClass}>Filter by status</label>
              <select id="pod-status-filter" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)} className={inputClass}>
                <option value="all">All statuses</option>
                {Object.entries(podStatuses).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}
              </select>
            </div>
            <div className="min-w-0 sm:col-span-2 md:col-span-1">
              <label htmlFor="pod-select" className={labelClass}>Select pod</label>
              <select id="pod-select" value={selectedId} onChange={(event) => selectPod(event.target.value)} className={inputClass}>
                {filteredPods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name} · {pod.location || 'No location'}</option>)}
              </select>
            </div>
          </div>

          {!filteredPods.length ? <div className="rounded-xl border border-[#303030] bg-[#171717] p-6 text-sm text-neutral-300">
            {search || statusFilter !== 'all' ? 'No pods match the current search or status filter.' : 'No pods are currently available in the public pod listing.'}
          </div> : <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[375px_minmax(0,1fr)]">
            <div className="min-w-0 space-y-5 rounded-xl border border-[#303030] bg-[#171717] p-5">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <h3 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{selectedPod?.name}</h3>
                {selectedPod && <span className="min-w-0 break-all text-xs text-neutral-400">{selectedPod.id}</span>}
              </div>
              {selectedPod?.image_url ? (
                <div className="h-48 w-full overflow-hidden rounded-lg bg-[#202020]"><img src={selectedPod.image_url} alt={selectedPod.name} className="h-full w-full object-cover" /></div>
              ) : <div className="flex h-40 items-center justify-center rounded-lg bg-[#202020] text-xs text-neutral-500">No pod image</div>}
              <div className="space-y-4 text-sm">
                <div className="flex justify-between gap-4"><span className="text-neutral-400">Location</span><span className="min-w-0 text-right [overflow-wrap:anywhere]">{selectedPod.location || '—'}</span></div>
                <div className="flex justify-between gap-4"><span className="text-neutral-400">Capacity</span><span>{selectedPod.capacity} people maximum</span></div>
                <div className="flex justify-between gap-4"><span className="text-neutral-400">Rate</span><span>{selectedPod.hourlyRate == null ? 'Not set' : `LKR ${selectedPod.hourlyRate.toLocaleString()} / hour`}</span></div>
              </div>
              {status && <span className={`inline-block rounded-md px-3 py-1 text-xs font-semibold ${status.style}`}>● {status.label}</span>}
              {selectedPod.description && <p className="break-words text-sm text-neutral-300">{selectedPod.description}</p>}
            </div>

            <div className="min-w-0 space-y-5 rounded-xl border border-[#303030] bg-[#171717] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">Pod details</h3>
                  <p className="mt-1 text-xs text-neutral-400">Read-only listing from the existing public pods API.</p>
                </div>
                <span className="rounded-md bg-neutral-800 px-3 py-1 text-xs font-semibold text-neutral-300">Read only</span>
              </div>
              <div>
                <h4 className="mb-2 text-xs text-neutral-400">Equipment</h4>
                {selectedPod.equipment.length ? (
                  <ul className="flex flex-wrap gap-2">{selectedPod.equipment.map((item, index) => <li key={`${item}-${index}`} className="max-w-full break-words rounded-md bg-[#202020] px-3 py-2 text-sm">{item}</li>)}</ul>
                ) : <p className="text-sm text-neutral-500">No equipment listed.</p>}
              </div>
              <div className="rounded-lg border border-[#303030] bg-[#202020] p-4">
                <h4 className="text-sm font-semibold">Admin changes unavailable</h4>
                <p className="mt-2 text-xs leading-5 text-neutral-400">Create and update actions, device assignment, status changes, maintenance scheduling and deletion remain unavailable until Admin authorization is integrated.</p>
              </div>
            </div>
          </div>}
        </>
      )}
    </div>
  );
}

export default PodManagementPage;
