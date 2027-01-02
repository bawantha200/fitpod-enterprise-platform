import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LockKeyhole, X } from 'lucide-react';
import { useStaffSession } from '../../auth/staffSessionContext';
import { useOutletContext } from 'react-router-dom';
import PortalAccountPage from '../../../shared/components/PortalAccountPage';
import { passwordByteLength, passwordGuidance, passwordIssue } from '../../auth/operationalStaffPassword';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime';
function PasswordField({ name, label, autoComplete, describedBy }) {
  const [visible, setVisible] = useState(false);
  const id = 'staff-profile-' + name;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="relative">
        <input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
          aria-describedby={describedBy} required spellCheck={false} autoCapitalize="none"
          className={'h-11 w-full rounded-lg border border-adm-line bg-adm-side px-3 pr-12 ' + focus} />
        <button type="button" onClick={() => setVisible(value => !value)} aria-controls={id}
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          aria-pressed={visible}
          className={'absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg text-adm-muted hover:text-white ' + focus}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function ChangePasswordModal({ onClose }) {
  const { changePassword } = useStaffSession();
  const dialogRef = useRef(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('[name="currentPassword"]')?.focus();
    return () => {
      if (dialog.open) dialog.close();
      opener?.focus({ preventScroll: true });
    };
  }, []);

  function requestClose(event) {
    event?.preventDefault();
    if (!busy) onClose();
  }

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const { currentPassword, newPassword, confirmation } = Object.fromEntries(new FormData(form));
    const issue = passwordByteLength(currentPassword) > 72
      ? 'Your current password must fit within 72 UTF-8 bytes.'
      : passwordIssue(newPassword, confirmation)
        || (currentPassword === newPassword ? 'Choose a password different from your current password.' : null);
    if (issue) {
      setError(issue);
      return;
    }

    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await changePassword({ currentPassword, newPassword, confirmation });
      form.reset();
      onClose();
    } catch (failure) {
      setError(failure.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={requestClose}
      onClick={event => { if (event.target === event.currentTarget) requestClose(event); }}
      aria-labelledby="staff-password-dialog-title"
      aria-describedby="staff-password-dialog-description"
      className="portal-account fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-adm-line bg-adm-card p-0 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="border-b border-adm-line p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-adm-lime/25 bg-adm-lime/10 text-adm-lime">
            <LockKeyhole size={21} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="staff-password-dialog-title" className="text-lg font-semibold sm:text-xl">Change password</h2>
            <p id="staff-password-dialog-description" className="mt-1.5 text-sm leading-relaxed text-adm-muted">
              You will be logged out of the Staff Portal on all devices after updating your password.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            aria-label="Close change password"
            className={'grid size-9 shrink-0 place-items-center rounded-lg text-adm-muted hover:bg-adm-side hover:text-white disabled:opacity-40 ' + focus}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      <form onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} className="min-w-0 space-y-4 p-5 disabled:opacity-70 sm:p-6">
          <PasswordField name="currentPassword" label="Current password" autoComplete="current-password" />
          <div className="space-y-1.5">
            <PasswordField name="newPassword" label="New password" autoComplete="new-password" describedBy="staff-password-guidance" />
            <p id="staff-password-guidance" className="text-xs leading-relaxed text-adm-muted">{passwordGuidance}</p>
          </div>
          <PasswordField name="confirmation" label="Confirm new password" autoComplete="new-password" />
          {error && <p role="alert" className="rounded-lg border border-adm-red/30 bg-adm-red/10 px-3 py-2 text-sm text-adm-red">{error}</p>}
        </fieldset>

        <div className="flex flex-col-reverse gap-3 border-t border-adm-line p-5 sm:flex-row sm:justify-end sm:p-6">
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className={'min-h-11 rounded-lg border border-adm-line bg-adm-side px-4 py-2.5 text-sm font-medium hover:brightness-125 disabled:opacity-50 ' + focus}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={'min-h-11 rounded-lg bg-adm-lime px-5 py-2.5 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-60 ' + focus}
          >
            {busy ? 'Updating password…' : 'Update password'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function StaffProfilePage() {
  const { session } = useStaffSession();
  const changePassword = useOutletContext();
  return <PortalAccountPage user={session} changePassword={changePassword} fields={[
    ['Employee code', session.employeeCode],
    ['Phone number', session.phone],
    ['Joined date', session.joinedDate],
  ]} />;
}
