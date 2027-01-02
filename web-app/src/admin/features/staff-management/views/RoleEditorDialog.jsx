import { useEffect, useId, useRef, useState } from 'react';
import Dialog from '../../../../shared/components/Dialog';
import { action, field, primary } from './ManagementFields';
import PermissionPicker, { SelectedPermissions } from './PermissionPicker';
import { isAssignable, selectedPermissionGroups, suggestRoleCode } from '../viewmodels/permissionSelection.js';

const reserved = new Set(['ADMIN', 'SUPER_ADMIN', 'SYSTEM_ADMIN', 'CAFE_STAFF', 'DEVELOPMENT_STAFF']);
const sameGrants = (left, right) => left.length === right.length && left.every(code => right.includes(code));

export default function RoleEditorDialog({ role, catalogue, onClose, onSave }) {
  const id = useId();
  const [draft, setDraft] = useState(() => ({
    name: role?.name ?? '', description: role?.description ?? '', code: '',
  }));
  const [permissions, setPermissions] = useState(() => role?.permissions ?? []);
  const [review, setReview] = useState(false);
  const codeEdited = useRef(false);
  const codeInput = useRef(null);
  const reviewTitle = useRef(null);
  const roleName = useRef(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const keepEditing = useRef(null);
  const cancelButton = useRef(null);
  const restoreEditorFocus = useRef(false);
  const changedGrants = !sameGrants(permissions, role?.permissions ?? []);
  const retainedAdjustment = role?.permissions.includes('inventory.stock.adjust') === true;
  const dirty = changedGrants || draft.name !== (role?.name ?? '') ||
    draft.description !== (role?.description ?? '') || Boolean(draft.code);
  const blockedGrants = changedGrants && permissions.some(code =>
    !(retainedAdjustment && code === 'inventory.stock.adjust') &&
    !catalogue.some(item => item.code === code && isAssignable(item)));

  useEffect(() => {
    if (review) reviewTitle.current?.focus();
    else roleName.current?.focus();
  }, [review]);

  useEffect(() => {
    if (confirmDiscard) keepEditing.current?.focus();
    else if (restoreEditorFocus.current) {
      restoreEditorFocus.current = false;
      cancelButton.current?.focus();
    }
  }, [confirmDiscard]);

  useEffect(() => {
    if (!dirty) return;
    function protect(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [dirty]);

  function requestClose() {
    if (saving.current || confirmDiscard) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function change(event) {
    const { name, value } = event.currentTarget;
    event.currentTarget.setCustomValidity('');
    if (name === 'code') codeEdited.current = true;
    const suggest = !role && name === 'name' && !codeEdited.current;
    if (suggest) codeInput.current?.setCustomValidity('');
    setDraft(previous => ({ ...previous, [name]: value, ...(suggest && { code: suggestRoleCode(value) }) }));
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (saving.current || confirmDiscard || blockedGrants) return;
    const { elements } = event.currentTarget;
    if (!review) {
      if (draft.name.trim().length < 2) elements.namedItem('name').setCustomValidity('Enter at least two characters.');
      if (!role && reserved.has(draft.code)) elements.namedItem('code').setCustomValidity('Choose a code for a custom role.');
      if (!event.currentTarget.reportValidity()) return;
      setReview(true);
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave({
        name: draft.name.trim(), description: draft.description.trim(),
        ...(!role ? { code: draft.code, permissions } : {
          version: role.version, ...(changedGrants && {
            permissions: permissions.filter(code => code !== 'inventory.stock.adjust'),
          }),
        }),
      });
    } catch (failure) {
      setError(failure.message || 'The role could not be saved.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog labelledBy={id + '-title'} describedBy={id + '-intro'} dismissible={!busy} onDismiss={requestClose}
      className="inset-0 m-auto max-h-none w-[95vw] max-w-[110rem]! overflow-hidden rounded-xl">
      <form onSubmit={submit} aria-busy={busy}
        className="flex h-[calc(100dvh-1rem)] min-h-0 flex-col overflow-hidden rounded-xl border border-adm-line bg-adm-card sm:h-[94dvh]">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-adm-line px-3 py-2 sm:px-5">
          <div className="min-w-0">
            <h2 id={id + '-title'} className="font-semibold sm:text-lg">{role ? 'Edit Custom Role' : 'Create Custom Role'}</h2>
            <p id={id + '-intro'} className="text-xs text-adm-muted">Set operational access for Staff.</p>
          </div>
          <span aria-live="polite" className="ml-auto shrink-0 text-xs font-medium text-adm-lime">{permissions.length} selected</span>
          <button type="button" className={action} onClick={requestClose} disabled={busy || confirmDiscard}>Close</button>
        </header>

        <fieldset disabled={busy || confirmDiscard || review} hidden={review}
          className={(review ? 'hidden ' : 'flex ') + 'min-h-0 min-w-0 flex-1 flex-col gap-2 px-2.5 py-2 sm:px-5'}>
          <div className="grid shrink-0 grid-cols-2 gap-x-2 gap-y-1.5 sm:gap-x-3">
            <label className="min-w-0 space-y-0.5 text-xs"><span className="font-medium">Role name</span>
              <input ref={roleName} className={field + ' py-1.5'} name="name" data-dialog-focus required minLength={2} maxLength={120}
                value={draft.name} placeholder="e.g. Café shift lead" onChange={change} />
            </label>
            {!role ? <label className="min-w-0 space-y-0.5 text-xs"><span className="font-medium">Role code</span>
              <input ref={codeInput} className={field + ' py-1.5'} name="code" required minLength={3} maxLength={63} pattern="[A-Z][A-Z0-9_]*"
                title="Start with a letter. Use uppercase letters, digits and underscores." value={draft.code}
                placeholder="CAFE_SHIFT_LEAD" onChange={change} />
            </label> : <div className="min-w-0 space-y-0.5 text-xs">
              <p className="font-medium">Role code</p><p className="min-h-8 wrap-anywhere rounded-lg bg-adm-side px-3 py-2 text-adm-muted">{role.code}</p>
            </div>}
            <label className="col-span-2 min-w-0 space-y-0.5 text-xs">
              <span className="font-medium">Description <span className="font-normal text-adm-muted">(optional)</span></span>
              <textarea className={field + ' block resize-none py-1.5'} name="description" rows={1} maxLength={1000}
                value={draft.description} placeholder="Describe who needs this role and why." onChange={change} />
            </label>
          </div>
          <PermissionPicker catalogue={catalogue} value={permissions} onChange={setPermissions} />
        </fieldset>
        {review && <section className="portal-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6">
          <h3 ref={reviewTitle} tabIndex={-1} className="text-base font-semibold">{role ? 'Review Changes' : 'Review Role'}</h3>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <div className="min-w-0"><dt className="text-xs text-adm-muted">Role name</dt><dd className="wrap-anywhere">{draft.name.trim()}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-adm-muted">Role code</dt><dd className="wrap-anywhere">{role?.code ?? draft.code}</dd></div>
            {draft.description.trim() && <div className="col-span-2 min-w-0">
              <dt className="text-xs text-adm-muted">Description</dt><dd className="wrap-anywhere whitespace-pre-wrap">{draft.description.trim()}</dd>
            </div>}
          </dl>
          <div className="mt-3 rounded-lg border border-adm-line bg-adm-side">
            <h4 className="border-b border-adm-line px-3 py-2 text-xs font-semibold">Selected permissions</h4>
            <SelectedPermissions groups={selectedPermissionGroups(catalogue, permissions)} />
          </div>
        </section>}

        <footer className="shrink-0 space-y-2 border-t border-adm-line bg-adm-card px-3 py-2 sm:px-5">
          {confirmDiscard ? <div>
            <p role="alert" className="text-sm font-semibold">Discard unsaved changes?</p>
            <div className="mt-2 flex flex-wrap justify-end gap-2">
              <button ref={keepEditing} type="button" className={action} onClick={() => {
                restoreEditorFocus.current = true;
                setConfirmDiscard(false);
              }}>Keep editing</button>
              <button type="button" className={action + ' text-adm-red'} onClick={onClose}>Discard changes</button>
            </div>
          </div> : <>
            {error && <p role="alert" className="text-sm text-adm-red">{error}</p>}
            {blockedGrants && <p role="alert" className="text-sm text-adm-red">
              This role contains grants outside the editable catalogue. Keep its existing grants to update the role details.
            </p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-adm-muted">{permissions.length} {permissions.length === 1 ? 'permission' : 'permissions'} selected</span>
              <div className="flex flex-wrap gap-2">
                <button ref={cancelButton} type="button" className={action} disabled={busy} onClick={requestClose}>Cancel</button>
                {review && <button type="button" className={action} disabled={busy} onClick={() => setReview(false)}>Back to edit</button>}
                <button type="submit" className={primary} disabled={busy || blockedGrants}>
                  {busy ? <span role="status">Saving...</span> : review ? (role ? 'Save changes' : 'Create role') : (role ? 'Review Changes' : 'Review Role')}
                </button>
              </div>
            </div>
          </>}
        </footer>
      </form>
    </Dialog>
  );
}
