import { useState } from 'react';
import { Dumbbell, Image as ImageIcon, Plus, X } from 'lucide-react';
import Dialog from '../../../../../shared/components/Dialog';
import usePodManagement from '../../viewmodels/usePodManagement';
import { podStatuses } from '../../models/podModel';

const inputClass = 'w-full min-w-0 rounded-lg border border-[#303030] bg-[#202020] px-3 py-3 text-sm outline-none transition focus:border-[#B6FF00] focus:ring-1 focus:ring-[#B6FF00]';
const labelClass = 'mb-2 block text-xs font-medium text-neutral-300';
const errorClass = 'mt-1 text-xs text-red-300';

function Field({ id, label, error, children }) {
  return <div><label htmlFor={id} className={labelClass}>{label}</label>{children}{error && <p id={`${id}-error`} className={errorClass}>{error}</p>}</div>;
}

function ImagePreview({ url }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#414141] bg-[#202020] text-center text-neutral-500"><ImageIcon aria-hidden="true" size={26} /><span className="text-xs">{failed ? 'Image preview unavailable' : 'Image preview will appear here'}</span></div>;
  return <img src={url} alt="Pod preview" className="aspect-[16/9] w-full rounded-xl border border-[#303030] bg-[#202020] object-cover" onError={() => setFailed(true)} />;
}

function EquipmentEditor({ state }) {
  const { form, formErrors, updateForm, addEquipment, removeEquipment } = state;
  const addFromInput = () => { addEquipment(); };
  return <div>
    <label htmlFor="pod-equipment" className={labelClass}>Equipment</label>
    <div className="rounded-lg border border-[#303030] bg-[#202020] p-2 focus-within:border-[#B6FF00] focus-within:ring-1 focus-within:ring-[#B6FF00]">
      <div className="flex flex-wrap gap-2">{form.equipment.map((item) => <span key={item} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#B6FF00]/10 px-2.5 py-1.5 text-xs text-[#D7FF7A]"><span className="break-words">{item}</span><button type="button" onClick={() => removeEquipment(item)} aria-label={`Remove ${item}`} className="rounded-full p-0.5 text-[#B6FF00] hover:bg-[#B6FF00]/20"><X aria-hidden="true" size={13} /></button></span>)}</div>
      <div className="mt-2 flex items-center gap-2"><input id="pod-equipment" value={form.equipmentDraft} onChange={(event) => updateForm('equipmentDraft', event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addFromInput(); } }} placeholder="Add equipment" className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm outline-none placeholder:text-neutral-600" /><button type="button" onClick={addFromInput} aria-label="Add equipment" className="rounded-md p-2 text-[#B6FF00] hover:bg-[#B6FF00]/10"><Plus aria-hidden="true" size={17} /></button></div>
    </div>
    <p className="mt-1 text-xs text-neutral-500">Press Enter or comma to add an item.</p>{formErrors.equipment && <p className={errorClass}>{formErrors.equipment}</p>}
  </div>;
}

function PodFormDialog({ state }) {
  const { editingId, form, formErrors, formError, saving, updateForm, closeForm, save } = state;
  const isEdit = Boolean(editingId);
  return <Dialog id="pod-form-dialog" labelledBy="pod-form-title" describedBy="pod-form-description" onDismiss={closeForm} dismissible={!saving} className="!inset-0 !m-auto !h-[calc(100dvh-2rem)] !max-h-[720px] !w-[calc(100%-1rem)] !max-w-[880px] !overflow-hidden !rounded-2xl !border !border-[#303030] !bg-[#171717] shadow-2xl">
    <form onSubmit={(event) => { event.preventDefault(); if (!saving) void save(); }} noValidate className="flex h-full min-h-0 w-full flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#303030] bg-[#171717] px-4 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#B6FF00]/10 text-[#B6FF00]"><Dumbbell aria-hidden="true" size={19} /></span><div className="min-w-0"><h2 id="pod-form-title" className="truncate text-lg font-bold sm:text-xl">{isEdit ? 'Edit pod' : 'Add pod'}</h2><p id="pod-form-description" className="text-xs text-neutral-400">{isEdit ? 'Update this pod’s details.' : 'Add a pod to the FitPod catalog.'}</p></div></div><button data-dialog-focus type="button" onClick={closeForm} disabled={saving} aria-label="Close pod form" className="rounded-lg p-2 text-neutral-400 transition hover:bg-white/5 hover:text-white disabled:opacity-50"><X aria-hidden="true" size={20} /></button></header>
      <div className="portal-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="space-y-4" aria-labelledby="pod-details-heading"><h3 id="pod-details-heading" className="text-sm font-semibold text-[#B6FF00]">Pod details</h3><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2"><Field id="pod-name" label="Pod name" error={formErrors.name}><input id="pod-name" autoFocus={!isEdit} required maxLength={100} className={inputClass} value={form.name} onChange={(event) => updateForm('name', event.target.value)} aria-invalid={Boolean(formErrors.name)} aria-describedby={formErrors.name ? 'pod-name-error' : undefined} /></Field><Field id="pod-location" label="Location" error={formErrors.location}><input id="pod-location" className={inputClass} value={form.location} onChange={(event) => updateForm('location', event.target.value)} /></Field><Field id="pod-capacity" label="Capacity" error={formErrors.capacity}><input id="pod-capacity" type="number" min="1" step="1" required className={inputClass} value={form.capacity} onChange={(event) => updateForm('capacity', event.target.value)} aria-invalid={Boolean(formErrors.capacity)} aria-describedby={formErrors.capacity ? 'pod-capacity-error' : undefined} /></Field><div className="hidden xl:block" /></div><EquipmentEditor state={state} /></section>
          <section className="space-y-4" aria-labelledby="pod-image-heading"><h3 id="pod-image-heading" className="text-sm font-semibold text-[#B6FF00]">Pod image</h3><ImagePreview key={form.image_url} url={form.image_url} /><Field id="pod-image-url" label="Image URL" error={formErrors.image_url}><input id="pod-image-url" type="url" className={inputClass} value={form.image_url} onChange={(event) => updateForm('image_url', event.target.value)} placeholder="https://example.com/pod.webp" aria-invalid={Boolean(formErrors.image_url)} aria-describedby={formErrors.image_url ? 'pod-image-url-error' : undefined} /></Field></section>
        </div>
        <div className="mt-6"><Field id="pod-description" label="Description" error={formErrors.description}><textarea id="pod-description" rows="4" maxLength={1000} className={`${inputClass} resize-y`} value={form.description} onChange={(event) => updateForm('description', event.target.value)} placeholder="Describe this pod for staff and customers." /></Field></div>
        <p className="mt-4 rounded-lg border border-[#303030] bg-[#171717] px-3 py-2.5 text-xs leading-5 text-neutral-400">Hourly rate is read-only here. Booking prices are managed through the canonical Booking Pricing rules.</p>
        {formError && <p role="alert" className="mt-4 rounded-lg border border-red-900/70 bg-red-950/30 p-3 text-sm text-red-200">{formError}</p>}
      </div>
      <footer className="flex shrink-0 flex-col-reverse gap-2 border-t border-[#303030] bg-[#171717] px-4 py-4 sm:flex-row sm:justify-end sm:px-6"><button type="button" onClick={closeForm} disabled={saving} className="rounded-lg border border-[#3A3A3A] bg-[#202020] px-4 py-3 text-sm font-semibold text-neutral-200 transition hover:border-neutral-500 disabled:opacity-50">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-[#B6FF00] px-4 py-3 text-sm font-bold text-black transition hover:bg-[#C8FF45] disabled:cursor-wait disabled:opacity-50">{saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add pod'}</button></footer>
    </form>
  </Dialog>;
}

function PodManagementPage() {
  const state = usePodManagement();
  const { filteredPods, selectedPod, summary, selectedId, selectPod, search, setSearch, statusFilter, setStatusFilter, loading, error, notice, clearNotice, refreshPods, openAddForm, openEditForm } = state;
  const status = selectedPod ? podStatuses[selectedPod.status] : null;
  return (
    <div className="w-full min-w-0 text-white">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div><h2 className="text-2xl font-bold sm:text-3xl">Pod management</h2><p className="mt-2 text-sm text-neutral-400">Manage pod details while protected booking and pricing rules remain intact.</p></div>
        <div className="flex w-full gap-2 sm:w-auto"><button type="button" onClick={openAddForm} className="flex-1 rounded-lg bg-[#B6FF00] px-4 py-3 text-sm font-bold text-black sm:flex-none">Add pod</button><button type="button" onClick={() => void refreshPods()} disabled={loading} className="flex-1 rounded-lg border border-[#303030] bg-[#202020] px-4 py-3 text-sm font-semibold disabled:opacity-50 sm:flex-none">{loading ? 'Loading…' : 'Refresh'}</button></div>
      </div>
      {error && <div role="alert" className="mb-5 rounded-lg border border-red-900 bg-red-950/50 p-3 text-sm text-red-200">Could not load pod data: {error}</div>}
      {notice && <div role="status" className="mb-5 flex justify-between gap-3 rounded-lg border border-green-900 bg-green-950/40 p-3 text-sm text-green-200">{notice}<button type="button" onClick={clearNotice} aria-label="Dismiss notice">×</button></div>}
      {loading && !state.pods.length ? <div role="status" className="rounded-xl border border-[#303030] bg-[#171717] p-5 text-sm text-neutral-300">Loading pods…</div> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">{[['Total', summary.total], ['Available', summary.available], ['Occupied', summary.occupied], ['Maintenance', summary.maintenance]].map(([label, value]) => <div key={label} className="rounded-xl border border-[#303030] bg-[#171717] p-4"><p className="text-xs text-neutral-400">{label}</p><p className="mt-1 text-2xl font-bold">{value}</p></div>)}</div>
          <div className="mb-5 grid gap-3 sm:grid-cols-2"><div><label htmlFor="pod-search" className={labelClass}>Search pods</label><input id="pod-search" className={inputClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, location or ID" /></div><div><label htmlFor="pod-status-filter" className={labelClass}>Filter by status</label><select id="pod-status-filter" className={inputClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(podStatuses).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}</select></div></div>
          {!filteredPods.length ? <div className="rounded-xl border border-[#303030] bg-[#171717] p-6 text-sm text-neutral-300">{search || statusFilter !== 'all' ? 'No pods match the current filters.' : 'No pods are currently available.'}</div> : <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <div className="space-y-2" aria-label="Pod list">{filteredPods.map((pod) => <button type="button" key={pod.id} onClick={() => selectPod(pod.id)} className={`w-full rounded-xl border p-4 text-left ${pod.id === selectedId ? 'border-[#B6FF00] bg-[#202719]' : 'border-[#303030] bg-[#171717] hover:border-neutral-500'}`}><div className="flex justify-between gap-3"><span className="break-words font-semibold">{pod.name}</span><span className={`shrink-0 rounded px-2 py-1 text-xs ${podStatuses[pod.status]?.style || 'bg-neutral-800 text-neutral-400'}`}>{podStatuses[pod.status]?.label || pod.status}</span></div><p className="mt-2 text-sm text-neutral-400">{pod.location || 'No location'} · capacity {pod.capacity}</p></button>)}</div>
            {selectedPod && <div className="min-w-0 rounded-xl border border-[#303030] bg-[#171717] p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="break-words text-xl font-semibold">{selectedPod.name}</h3><p className="mt-1 break-all text-xs text-neutral-500">{selectedPod.id}</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => openEditForm(selectedPod)} className="rounded-lg border border-[#B6FF00] px-3 py-2 text-sm text-[#B6FF00]">Edit pod</button>{selectedPod.status !== 'OCCUPIED' && <button type="button" disabled={state.saving} onClick={() => void state.setMaintenance(selectedPod.status !== 'MAINTENANCE')} className="rounded-lg border border-[#303030] bg-[#202020] px-3 py-2 text-sm text-neutral-200 disabled:opacity-50">{selectedPod.status === 'MAINTENANCE' ? 'Reopen pod' : 'Maintenance'}</button>}</div></div>{selectedPod.image_url ? <img src={selectedPod.image_url} alt="" className="mt-5 h-48 w-full rounded-lg bg-[#202020] object-cover" onError={(event) => { event.currentTarget.style.display = 'none'; event.currentTarget.nextElementSibling.style.display = 'flex'; }} /> : null}<div className="mt-5 hidden h-32 items-center justify-center rounded-lg bg-[#202020] text-sm text-neutral-500" style={{ display: selectedPod.image_url ? 'none' : 'flex' }}>No pod image</div><div className="mt-5 grid gap-3 text-sm sm:grid-cols-2"><div><span className="text-neutral-400">Location</span><p>{selectedPod.location || 'Not set'}</p></div><div><span className="text-neutral-400">Capacity</span><p>{selectedPod.capacity} people</p></div><div><span className="text-neutral-400">Status</span><p>{status?.label || selectedPod.status}</p></div><div><span className="text-neutral-400">Hourly rate</span><p>{selectedPod.hourlyRate == null ? 'Canonical pricing rules' : `LKR ${selectedPod.hourlyRate.toLocaleString()} (display only)`}</p></div></div>{selectedPod.description && <p className="mt-5 break-words text-sm text-neutral-300">{selectedPod.description}</p>}<div className="mt-5"><h4 className="mb-2 text-sm font-semibold">Equipment</h4>{selectedPod.equipment.length ? <ul className="flex flex-wrap gap-2">{selectedPod.equipment.map((item, index) => <li key={`${item}-${index}`} className="rounded-md bg-[#202020] px-3 py-2 text-sm">{item}</li>)}</ul> : <p className="text-sm text-neutral-500">No equipment listed.</p>}</div></div>}
          </div>}
        </>
      )}
      {state.formOpen && <PodFormDialog state={state} />}
    </div>
  );
}
export default PodManagementPage;
