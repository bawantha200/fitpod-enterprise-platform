import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LockKeyhole, ShieldCheck, X } from 'lucide-react';
import { useAdminSession } from './adminSessionContext';
import { ADMIN_PASSWORD_MINIMUM, validSetupPassword } from '../features/administrator-accounts/setupPolicy';
import Dialog from '../../shared/components/Dialog';

const root = '/administrator-accounts/self/password';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime';
const secondary = 'min-h-11 rounded-lg border border-adm-line px-4 py-2 text-sm font-semibold hover:bg-adm-chip disabled:opacity-50 ' + focus;

function PasswordField({ name, label, autoComplete, initialFocus = false }) {
  const [visible, setVisible] = useState(false);
  const id = 'admin-own-password-' + name;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="relative">
        <input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
          data-dialog-focus={initialFocus || undefined} autoFocus={initialFocus} required spellCheck={false} autoCapitalize="none"
          className={'h-11 w-full rounded-lg border border-adm-line bg-adm-side px-3 pr-12 ' + focus} />
        <button type="button" aria-controls={id} aria-pressed={visible} aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          className={'absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-adm-muted hover:text-white ' + focus}
          onClick={() => setVisible(value => !value)}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

function changeError(error) {
  if (error.kind === 'input') return 'The current password was not accepted, or the new password does not meet the Admin policy.';
  if (error.kind === 'limited') return 'Too many attempts. Wait a minute before trying again.';
  if (error.status === 409) return 'Your account or session changed. Log in again before retrying.';
  if (error.kind === 'unauthorized' || error.kind === 'forbidden') return 'Your Admin session is no longer authorized. Log in again.';
  if (error.kind === 'unavailable') return 'Password change is unavailable or the result could not be confirmed. Try logging in before retrying.';
  return 'The result could not be confirmed. Try logging in with your new password before retrying.';
}

export default function AdminPasswordChangeDialog({ onClose }) {
  const { session, snapshot: { user } } = useAdminSession();
  const [availability, setAvailability] = useState('checking');
  const [revision, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    session.request({ path: root + '-capability', signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        setAvailability(response.data?.success === true && response.data.data?.enabled === true ? 'ready' : 'disabled');
      })
      .catch(() => { if (!controller.signal.aborted) setAvailability('error'); });
    return () => controller.abort();
  }, [session, revision]);

  async function submit(event) {
    event.preventDefault();
    if (availability !== 'ready' || submitting.current) return;
    const form = event.currentTarget;
    const { currentPassword, newPassword, confirmation } = Object.fromEntries(new FormData(form));
    if (!currentPassword || new TextEncoder().encode(currentPassword).length > 72) {
      setError('Enter your current password.');
      return;
    }
    if (!validSetupPassword(newPassword, confirmation)) {
      setError(`Use matching passwords with at least ${ADMIN_PASSWORD_MINIMUM} characters and at most 72 UTF-8 bytes.`);
      return;
    }
    if (currentPassword === newPassword) {
      setError('Choose a password different from your current password.');
      return;
    }
    submitting.current = true;
    form.reset();
    setBusy(true);
    setError('');
    try {
      const response = await session.request({ path: root, method: 'POST',
        data: { currentPassword, newPassword, confirmation } });
      if (response.status !== 204) throw new Error('Unconfirmed password change');
      // The server has already retired all sessions atomically. Do not wait
      // for an additional authenticated mutation using the revoked credential.
      onClose();
      session.signOutLocally();
    } catch (failure) {
      setError(changeError(failure));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog id="admin-password-dialog" labelledBy="admin-password-title" describedBy="admin-password-note"
      onDismiss={onClose} dismissible={!busy}
      className="inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[min(30rem,calc(100%_-_1.5rem))] overflow-y-auto overscroll-contain rounded-2xl shadow-2xl backdrop:backdrop-blur-sm">
      <div className="portal-account space-y-5 rounded-2xl border border-adm-line bg-adm-card p-4 sm:p-6">
        <header className="flex items-center gap-3 border-b border-adm-line pb-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-adm-lime/25 bg-adm-lime/10 text-adm-lime">
            <LockKeyhole size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="admin-password-title" className="text-lg font-semibold">Change password</h2>
            <p className="break-words text-xs text-adm-muted">{user.name} · Super Admin</p>
          </div>
          <button type="button" className={secondary + ' grid size-10 shrink-0 place-items-center p-0 text-adm-muted'} aria-label="Close"
            disabled={busy} onClick={onClose}><X size={18} aria-hidden="true" /></button>
        </header>
        <div className="flex items-start gap-2.5 rounded-xl border border-adm-lime/20 bg-adm-lime/5 p-3">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-adm-lime" aria-hidden="true" />
          <p id="admin-password-note" className="text-sm leading-relaxed text-adm-muted">Changing your password logs you out on all devices. Log in again with your new password.</p>
        </div>
        {availability === 'checking' && <p role="status" className="text-sm text-adm-muted">Checking password change availability…</p>}
        {availability === 'disabled' && <p role="alert" className="text-sm text-adm-muted">Password changes have not been enabled on this server.</p>}
        {availability === 'error' && <div role="alert" className="space-y-3 text-sm">
          <p>Unable to check password change availability.</p>
          <button type="button" className={secondary} onClick={() => { setAvailability('checking'); retry(value => value + 1); }}>Retry</button>
        </div>}
        {availability === 'ready' && <form className="space-y-4" onSubmit={submit} aria-busy={busy}>
          <fieldset disabled={busy} className="min-w-0 space-y-4 disabled:opacity-70">
            <PasswordField name="currentPassword" label="Current password" autoComplete="current-password" initialFocus />
            <PasswordField name="newPassword" label="New password" autoComplete="new-password" />
            <p className="text-xs leading-relaxed text-adm-muted">At least {ADMIN_PASSWORD_MINIMUM} characters and at most 72 UTF-8 bytes.</p>
            <PasswordField name="confirmation" label="Confirm new password" autoComplete="new-password" />
          </fieldset>
          {error && <p role="alert" className="rounded-lg border border-adm-red/30 bg-adm-red/10 px-3 py-2 text-sm text-adm-red">{error}</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-adm-line pt-4 sm:flex-row sm:justify-end">
            <button type="button" className={secondary} disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" disabled={busy} className={'min-h-11 rounded-lg bg-adm-lime px-5 py-2.5 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-50 ' + focus}>
              {busy ? 'Updating password…' : 'Save password'}
            </button>
          </div>
        </form>}
        {availability !== 'ready' && <div className="flex justify-end border-t border-adm-line pt-4">
          <button type="button" className={secondary} onClick={onClose}>Close</button>
        </div>}
      </div>
    </Dialog>
  );
}
