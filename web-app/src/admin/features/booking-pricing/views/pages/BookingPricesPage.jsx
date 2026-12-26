import { useRef, useState } from 'react';
import { Check, CircleDollarSign, Clock3, LockKeyhole, Plus, Search, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import useBookingPrices from '../../viewmodels/useBookingPrices';
import useBookingPricingDialog from '../../viewmodels/useBookingPricingDialog';
import {
  formatApplicableDays, formatPrice, formatPricingCount, weekdays,
} from '../../models/bookingPricingModel';
import StatusPill from '../../../../components/StatusPill';

const inputClass = 'mt-1.5 w-full min-w-0 rounded-lg border border-adm-line bg-adm-chip px-3 py-3 text-sm text-white outline-none focus:border-adm-lime disabled:cursor-not-allowed disabled:opacity-60';
const labelClass = 'block text-xs font-medium text-adm-muted';

function SummaryCard({ label, value, note, icon: Icon }) {
  return <article className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-4">
    <div className="flex items-start justify-between gap-2"><p className="text-xs text-adm-muted">{label}</p><Icon size={18} className="shrink-0 text-adm-lime" aria-hidden="true" /></div>
    <p className="mt-3 break-words text-xl font-bold text-white">{value}</p>
    <p className="mt-1 text-[10px] text-adm-muted">{note}</p>
  </article>;
}

function RuleForm({ state, active, dialogRef, nameRef, saveButtonRef, onEscape }) {
  const editing = state.rules.find((rule) => rule.id === state.editingId);
  const isDefault = Boolean(editing?.is_default);
  const errors = state.validationErrors;
  const described = (field) => errors[field] ? `${field}-error` : undefined;
  const errorText = (field) => errors[field] && <p id={`${field}-error`} className="mt-1 text-xs text-adm-red" role="alert">{errors[field]}</p>;

  useBookingPricingDialog({ active, dialogRef, initialFocusRef: nameRef, onEscape, restoreOnDeactivate: !state.saveConfirmation });

  return <div className="fixed inset-0 z-40 flex items-end justify-center overflow-y-auto bg-black/75 p-0 sm:items-center sm:p-4" role="presentation" aria-hidden={!active}>
    <section ref={dialogRef} tabIndex={-1} inert={!active} role="dialog" aria-modal={active ? 'true' : undefined} aria-labelledby="pricing-form-title" className="max-h-[94vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-adm-line bg-adm-card p-4 text-white sm:rounded-xl sm:p-6">
      <div className="flex items-start justify-between gap-4"><div><h2 id="pricing-form-title" className="text-lg font-semibold">{editing ? 'Edit pricing rule' : 'Add pricing rule'}</h2><p className="mt-1 text-xs text-adm-muted">{isDefault ? 'Default rule changes apply to all seven days.' : 'Special rules use FitPod local time (Asia/Colombo).'}</p></div><button type="button" onClick={state.closeForm} aria-label="Close form" className="rounded-lg border border-adm-line bg-adm-chip p-2 hover:border-adm-lime"><X size={17} /></button></div>
      {isDefault && <div className="mt-4 rounded-lg border border-adm-lime/30 bg-adm-lime/5 p-3 text-xs text-adm-muted"><ShieldCheck size={15} className="mr-2 inline text-adm-lime" />The active full-week default is protected. Only its name and hourly price can be edited.</div>}
      {state.formError && <div role="alert" className="mt-4 rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-sm text-adm-red">{state.formError}{state.formError.includes('Refresh and review') && <button type="button" onClick={async () => { if (await state.refreshRules()) state.closeForm(); }} className="ml-2 font-semibold underline">Discard edits and reload rule</button>}</div>}
      <div className="mt-5 space-y-4">
        <label className={labelClass}>Rule name
          <input ref={nameRef} id="pricing-rule-name" maxLength={100} value={state.form.rule_name} onChange={(event) => state.updateForm('rule_name', event.target.value)} className={inputClass} aria-invalid={Boolean(errors.rule_name)} aria-describedby={described('rule_name')} />
          {errorText('rule_name')}
        </label>
        <label className={labelClass}>Hourly price (LKR)
          <div className="relative"><span className="pointer-events-none absolute left-3 top-4 text-xs text-adm-muted">LKR</span><input id="pricing-rule-price" inputMode="decimal" value={state.form.price_per_hour} onChange={(event) => state.updateForm('price_per_hour', event.target.value)} className={`${inputClass} pl-12`} placeholder="2000.00" aria-invalid={Boolean(errors.price_per_hour)} aria-describedby={described('price_per_hour')} /></div>
          {errorText('price_per_hour')}
        </label>
        <fieldset>
          <legend className={labelClass}>Applicable days <span className="font-normal">(Sunday = 0)</span></legend>
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {weekdays.map((day) => {
              const checked = state.form.applicable_days.includes(day.value);
              return <label key={day.value} className={`flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition focus-within:ring-2 focus-within:ring-adm-lime focus-within:ring-offset-2 focus-within:ring-offset-adm-card ${checked ? 'border-adm-lime bg-adm-lime/10 text-adm-lime' : 'border-adm-line bg-adm-chip text-adm-muted'} ${isDefault ? 'cursor-not-allowed opacity-70' : ''}`}>
                <input type="checkbox" className="sr-only" checked={checked} disabled={isDefault} onChange={() => state.toggleDay(day.value)} aria-label={day.label} />
                {checked && <Check size={13} aria-hidden="true" />}{day.shortLabel}
              </label>;
            })}
          </div>
          {errorText('applicable_days')}
        </fieldset>
        {!isDefault && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className={labelClass}>Start time
            <input id="pricing-start-time" type="time" value={state.form.start_time} onChange={(event) => state.updateForm('start_time', event.target.value)} className={`${inputClass} [color-scheme:dark]`} aria-invalid={Boolean(errors.time)} aria-describedby={described('time')} />
          </label>
          <label className={labelClass}>End time
            <input id="pricing-end-time" type="time" value={state.form.end_time} onChange={(event) => state.updateForm('end_time', event.target.value)} className={`${inputClass} [color-scheme:dark]`} aria-invalid={Boolean(errors.time)} aria-describedby={described('time')} />
          </label>
          {errors.time && <div className="sm:col-span-2">{errorText('time')}</div>}
        </div>}
      </div>
      <div className="mt-6 flex flex-col-reverse gap-2 border-t border-adm-line pt-4 sm:flex-row sm:justify-end">
        <button type="button" disabled={state.isMutating} onClick={state.closeForm} className="rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold hover:border-neutral-500 disabled:opacity-60">Cancel</button>
        <button ref={saveButtonRef} type="button" disabled={Boolean(state.saveConfirmation) || state.isMutating} onClick={state.requestSaveConfirmation} className="rounded-lg bg-adm-lime px-4 py-3 text-sm font-bold text-black hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">Save pricing rule</button>
      </div>
    </section>
  </div>;
}

function PricingConfirmation({ title, message, onCancel, onConfirm, dialogRef, cancelRef, onEscape, isBusy }) {
  useBookingPricingDialog({
    active: true, dialogRef, initialFocusRef: cancelRef, onEscape,
  });
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" role="presentation">
    <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pricing-confirmation-title" aria-describedby="pricing-confirmation-message" className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-5 text-white">
      <h2 id="pricing-confirmation-title" className="text-lg font-semibold">{title}</h2>
      <p id="pricing-confirmation-message" className="mt-2 text-sm text-adm-muted">{message}</p>
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button ref={cancelRef} type="button" disabled={isBusy} onClick={onCancel} className="rounded-lg border border-adm-line bg-adm-chip px-4 py-2.5 text-sm disabled:opacity-60">Cancel</button>
        <button type="button" disabled={isBusy} onClick={onConfirm} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black disabled:opacity-60">{isBusy ? 'Saving…' : 'Confirm'}</button>
      </div>
    </section>
  </div>;
}

export default function BookingPricesPage() {
  const state = useBookingPrices();
  const [formOpen, setFormOpen] = useState(false);
  const formTriggerRef = useRef(null);
  const formDialogRef = useRef(null);
  const formNameRef = useRef(null);
  const saveButtonRef = useRef(null);
  const formConfirmationRef = useRef(null);
  const formConfirmationCancelRef = useRef(null);
  const activationDialogRef = useRef(null);
  const activationCancelRef = useRef(null);
  const activationEscape = () => state.cancelActivationChange();
  useBookingPricingDialog({
    active: Boolean(state.activationTarget), dialogRef: activationDialogRef,
    initialFocusRef: activationCancelRef,
    onEscape: activationEscape,
  });
  const openAdd = (event) => { formTriggerRef.current = event.currentTarget; state.openAddForm(); setFormOpen(true); };
  const openEdit = (rule, event) => { formTriggerRef.current = event.currentTarget; state.openEditForm(rule); setFormOpen(true); };
  const closeForm = () => { state.closeForm(); setFormOpen(false); };
  const confirmSave = async () => {
    if (await state.confirmSave()) {
      setFormOpen(false);
      requestAnimationFrame(() => formTriggerRef.current?.focus());
    }
  };
  const cancelSaveConfirmation = () => {
    state.cancelSaveConfirmation();
    requestAnimationFrame(() => saveButtonRef.current?.focus());
  };
  const closeActivation = () => state.cancelActivationChange();
  const confirmActivation = () => { void state.confirmActivationChange(); };
  const modalState = { ...state, closeForm };

  return <div className="min-w-0 space-y-5 text-white">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0"><h1 className="text-2xl font-bold sm:text-3xl">Booking Prices</h1><p className="mt-1 text-sm text-adm-muted">Review and manage the hourly rates used for FitPod bookings.</p></div>
      <button type="button" onClick={openAdd} disabled={state.loadStatus !== 'ready' || state.isMutating} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-adm-lime px-4 py-3 text-sm font-bold text-black disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"><Plus size={17} />Add Pricing Rule</button>
    </header>

    {state.podLoadStatus === 'loading' && <p role="status" className="rounded-lg border border-adm-line bg-adm-card p-4 text-sm text-adm-muted">Loading pods…</p>}
    {state.podLoadStatus === 'error' && <p role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-4 text-sm text-adm-red">{state.podLoadError}<button type="button" onClick={state.retryPods} className="ml-3 font-semibold underline">Retry</button></p>}
    {state.podLoadStatus === 'empty' && <p role="status" className="rounded-lg border border-adm-line bg-adm-card p-4 text-sm text-adm-muted">No pods are available for booking configuration.</p>}
    {state.podLoadStatus === 'ready' && <label className="block max-w-md text-xs font-medium text-adm-muted">Pod configuration
      <select value={state.podId} onChange={(event) => state.setPodId(event.target.value)} className={inputClass} disabled={state.isMutating || !state.pods.length}>
        {state.pods.map((pod) => <option key={pod.id} value={pod.id}>{pod.name}</option>)}
      </select>
    </label>}

    {state.podLoadStatus === 'ready' && <>
    <div className="rounded-xl border border-adm-line bg-adm-card px-4 py-3 text-xs text-adm-muted">Pricing changes affect newly priced bookings only. Existing bookings, pending payments, and active holds keep their previously calculated prices.</div>
    {state.loadStatus === 'error' && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-4 text-sm text-adm-red">{state.loadError}<button type="button" onClick={state.retry} className="ml-3 font-semibold underline">Retry</button></div>}
    {state.refreshError && <div role="alert" className="rounded-lg border border-adm-red/40 bg-adm-red-bg p-4 text-sm text-adm-red">{state.refreshError}<button type="button" onClick={state.retry} className="ml-3 font-semibold underline">Retry</button></div>}
    {state.notice && <div role="status" className="rounded-lg border border-adm-green/40 bg-adm-green-bg p-3 text-sm text-adm-green">{state.notice}</div>}

    <section aria-label="Pricing summary" className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
      <SummaryCard label="Default hourly price" value={state.integrationAvailable && state.statistics.defaultPrice ? formatPrice(state.statistics.defaultPrice) : '—'} note="Full-week fallback rate" icon={CircleDollarSign} />
      <SummaryCard label="Total pricing rules" value={formatPricingCount(state.statistics.total, state.integrationAvailable)} note="All default and special rules" icon={SlidersHorizontal} />
      <SummaryCard label="Active rules" value={formatPricingCount(state.statistics.active, state.integrationAvailable)} note="Available to future calculations" icon={Check} />
      <SummaryCard label="Inactive rules" value={formatPricingCount(state.statistics.inactive, state.integrationAvailable)} note="Saved, not currently applied" icon={Clock3} />
    </section>

    <section className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(150px,0.55fr)_minmax(150px,0.55fr)_auto] md:items-end" aria-label="Pricing rule filters">
      <label className={labelClass}>Search rule name
        <span className="relative mt-1.5 block"><input value={state.search} onChange={(event) => state.setSearch(event.target.value)} placeholder="Search pricing rules" className={`${inputClass} mt-0 pr-10`} /><Search size={16} className="pointer-events-none absolute right-3 top-3.5 text-adm-muted" aria-hidden="true" /></span>
      </label>
      <label className={labelClass}>Status<select value={state.statusFilter} onChange={(event) => state.setStatusFilter(event.target.value)} className={inputClass}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <label className={labelClass}>Rule type<select value={state.typeFilter} onChange={(event) => state.setTypeFilter(event.target.value)} className={inputClass}><option value="all">All rule types</option><option value="default">Default</option><option value="special">Special</option></select></label>
      <button type="button" onClick={state.clearFilters} className="rounded-lg border border-adm-line bg-adm-chip px-4 py-3 text-sm font-semibold hover:border-adm-lime">Clear filters</button>
    </section>

    <section className="min-w-0 rounded-xl border border-adm-line bg-adm-card p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-semibold">Pricing rules</h2><p className="mt-1 text-xs text-adm-muted">Times are interpreted in Asia/Colombo.</p></div><span className="text-xs text-adm-muted">{state.integrationAvailable ? `${state.filteredRules.length} shown · ${state.rules.length} total` : '—'}</span></div>
      {state.loadStatus === 'loading' && <p role="status" className="py-10 text-center text-sm text-adm-muted">Loading pricing rules…</p>}
      {state.loadStatus === 'refreshing' && <p role="status" className="mb-3 text-xs text-adm-muted">Refreshing pricing rules…</p>}
      {state.loadStatus === 'ready' && state.rules.length === 0 && <p className="py-10 text-center text-sm text-adm-muted">No pricing rules are available.</p>}
      <div className="overflow-x-auto">
        {state.loadStatus === 'ready' && state.rules.length > 0 && <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="bg-adm-chip text-[10px] uppercase tracking-wide text-adm-muted"><tr><th className="rounded-l-lg px-3 py-3">Rule name</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">Applicable days</th><th className="px-3 py-3">Time period</th><th className="px-3 py-3">Hourly price</th><th className="px-3 py-3">Status</th><th className="rounded-r-lg px-3 py-3">Actions</th></tr></thead>
          <tbody>{state.filteredRules.map((rule) => <tr key={rule.id} className="border-b border-adm-line last:border-0">
            <td className="max-w-56 px-3 py-4"><p className="break-words font-semibold text-white">{rule.rule_name}</p>{rule.is_default && <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-adm-muted"><LockKeyhole size={11} aria-hidden="true" />Protected full-week default</p>}</td>
            <td className="px-3 py-4"><span className={`rounded-md px-2 py-1 text-[10px] font-semibold ${rule.is_default ? 'bg-adm-lime/10 text-adm-lime' : 'bg-adm-chip text-adm-muted'}`}>{rule.is_default ? 'Default' : 'Special'}</span></td>
            <td className="max-w-36 px-3 py-4 text-adm-muted">{formatApplicableDays(rule.applicable_days)}</td>
            <td className="whitespace-nowrap px-3 py-4 text-adm-muted">{rule.is_default ? 'All day' : `${rule.start_time} – ${rule.end_time}`}</td>
            <td className="whitespace-nowrap px-3 py-4 font-semibold text-white">{formatPrice(rule.price_per_hour)}<span className="ml-1 text-[10px] font-normal text-adm-muted">/ hr</span></td>
            <td className="px-3 py-4"><StatusPill tone={rule.is_active ? 'green' : 'grey'}>{rule.is_active ? 'Active' : 'Inactive'}</StatusPill></td>
            <td className="px-3 py-4"><div className="flex items-center gap-3"><button type="button" onClick={(event) => openEdit(rule, event)} disabled={state.isMutating} className="font-semibold text-adm-lime hover:underline disabled:opacity-40">Edit</button>{!rule.is_default && <button type="button" role="switch" aria-checked={rule.is_active} aria-label={`${rule.is_active ? 'Deactivate' : 'Activate'} ${rule.rule_name}`} onClick={() => state.requestActivationChange(rule)} disabled={state.isMutating} className="inline-flex min-h-11 items-center gap-2 rounded-md text-xs font-semibold text-adm-muted hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:cursor-not-allowed disabled:opacity-40"><span aria-hidden="true" className={`flex h-5 w-9 items-center rounded-full border px-0.5 transition ${rule.is_active ? 'justify-end border-adm-lime bg-adm-lime/20' : 'justify-start border-adm-line bg-adm-chip'}`}><span className={`h-3.5 w-3.5 rounded-full ${rule.is_active ? 'bg-adm-lime' : 'bg-adm-muted'}`} /></span>{rule.is_active ? 'Deactivate' : 'Activate'}</button>}</div></td>
          </tr>)}</tbody>
        </table>}
        {state.loadStatus === 'ready' && state.rules.length > 0 && state.filteredRules.length === 0 && <div className="py-10 text-center"><p className="text-sm text-adm-muted">No pricing rules match these filters.</p><button type="button" onClick={state.clearFilters} className="mt-2 text-xs font-semibold text-adm-lime hover:underline">Clear filters</button></div>}
      </div>
      <p className="mt-3 text-[10px] text-adm-muted">No deletion action is available.</p>
    </section>

    </>}
    {formOpen && state.formSessionReady && <RuleForm
      state={modalState}
      active={!state.saveConfirmation}
      dialogRef={formDialogRef}
      nameRef={formNameRef}
      saveButtonRef={saveButtonRef}
      onEscape={closeForm}
    />}
    {state.formSessionReady && state.saveConfirmation && <PricingConfirmation
      title={state.saveConfirmation === 'add' ? 'Add Pricing Rule?' : 'Update Pricing Rule?'}
      message={state.saveConfirmation === 'add' ? 'Are you sure you want to create this pricing rule?' : 'Are you sure you want to save these pricing changes?'}
      onCancel={cancelSaveConfirmation}
      onConfirm={confirmSave}
      dialogRef={formConfirmationRef}
      cancelRef={formConfirmationCancelRef}
      onEscape={cancelSaveConfirmation}
      isBusy={state.isMutating}
    />}
    {state.activationTarget && <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" role="presentation"><section ref={activationDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pricing-activation-title" aria-describedby="pricing-activation-message" className="w-full max-w-md rounded-xl border border-adm-line bg-adm-card p-5"><h2 id="pricing-activation-title" className="text-lg font-semibold">{state.activationTarget.is_active ? 'Deactivate' : 'Activate'} pricing rule?</h2><p id="pricing-activation-message" className="mt-2 text-sm text-adm-muted">{state.activationTarget.is_active ? 'This rule will stop applying to newly priced bookings.' : 'This rule will be used for matching days and times. The backend checks for overlaps before allowing activation.'}</p><p className="mt-3 break-words text-sm font-semibold">{state.activationTarget.rule_name}</p>{state.activationError && <p role="alert" className="mt-3 rounded-lg border border-adm-red/40 bg-adm-red-bg p-3 text-xs text-adm-red">{state.activationError}{state.activationError.includes('Refresh and review') && <button type="button" onClick={async () => { if (await state.refreshRules()) state.cancelActivationChange(); }} className="ml-2 font-semibold underline">Reload latest rules</button>}</p>}<div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button ref={activationCancelRef} type="button" disabled={state.isMutating} onClick={closeActivation} className="rounded-lg border border-adm-line bg-adm-chip px-4 py-2.5 text-sm disabled:opacity-60">Cancel</button><button type="button" disabled={state.isMutating} onClick={confirmActivation} className="rounded-lg bg-adm-lime px-4 py-2.5 text-sm font-bold text-black disabled:opacity-60">{state.isMutating ? 'Saving…' : 'Confirm'}</button></div></section></div>}
  </div>;
}
