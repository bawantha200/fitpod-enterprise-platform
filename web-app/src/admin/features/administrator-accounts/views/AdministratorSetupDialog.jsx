import { useState } from 'react';
import { action, field, ManagementDialog, primary } from '../../staff-management/views/ManagementFields';
import { setupReasons, validateAdministratorDraft } from '../setupPolicy';

const initial = { name: '', email: '', employeeCode: '', reason: '' };

export default function AdministratorSetupDialog({ account, api, onClose, onSaved }) {
  const [draft, setDraft] = useState(initial);
  const [review, setReview] = useState(Boolean(account));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = account ? 'Reissue setup link' : 'Create Administrator';
  const change = event => setDraft(previous => ({ ...previous, [event.target.name]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!review) {
      const problem = validateAdministratorDraft(draft);
      if (problem) setError(problem);
      else setReview(true);
      return;
    }
    const form = event.currentTarget;
    const password = new FormData(form).get('password');
    if (typeof password !== 'string' || !password || new TextEncoder().encode(password).length > 72) {
      setError('Enter your current password.');
      return;
    }
    form.elements.password.value = '';
    setBusy(true);
    try {
      const path = account ? '/administrator-accounts/' + account.id + '/setup' : '/administrator-accounts';
      const result = await api(path, { method: 'POST', data: account ? { password } : { ...draft, password } });
      onSaved(result);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title={title} busy={busy} onClose={onClose}>
    <form key={String(review)} onSubmit={submit} className="space-y-4">
      {review ? <>
        <div className="space-y-1 text-sm">
          <p className="font-semibold">{account?.name ?? draft.name}</p>
          <p className="wrap-anywhere">{account?.email ?? draft.email}</p>
          <p>System Admin · {account?.employeeCode ?? draft.employeeCode}</p>
          <p>{account ? 'Replacing the setup link invalidates the previous link.' : draft.reason}</p>
        </div>
        <label className="block space-y-1 text-sm">Confirm your current password
          <input className={field} type="password" name="password" autoComplete="current-password" required autoFocus />
        </label>
      </> : <>
        <p className="text-sm text-adm-muted">The account holder sets their password using a link valid for 24 hours.</p>
        <label className="block space-y-1 text-sm">Name
          <input className={field} name="name" value={draft.name} onChange={change} minLength={2} maxLength={150} required autoFocus />
        </label>
        <label className="block space-y-1 text-sm">Account-holder email
          <input className={field} name="email" type="email" value={draft.email} onChange={change} maxLength={254} required />
        </label>
        <label className="block space-y-1 text-sm">Employee code
          <input className={field} name="employeeCode" value={draft.employeeCode} onChange={change} minLength={2} maxLength={50} required />
        </label>
        <label className="block space-y-1 text-sm">Reason
          <select className={field} name="reason" value={draft.reason} onChange={change} required>
            <option value="">Select a reason</option>
            {setupReasons.map(reason => <option key={reason}>{reason}</option>)}
          </select>
        </label>
      </>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {review && !account && <button type="button" className={action} onClick={() => { setReview(false); setError(''); }} disabled={busy}>Back</button>}
        <button type="submit" className={primary} disabled={busy}>{busy ? 'Submitting...' : review ? title : 'Review account'}</button>
      </div>
    </form>
  </ManagementDialog>;
}
