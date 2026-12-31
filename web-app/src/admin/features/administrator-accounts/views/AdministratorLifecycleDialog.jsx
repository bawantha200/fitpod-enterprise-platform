import { useState } from 'react';
import { ManagementDialog, action, field, primary } from '../../staff-management/views/ManagementFields';
import { lifecycleActions, lifecycleReasons, resetReasons } from '../lifecyclePolicy';

export default function AdministratorLifecycleDialog({ account, operation, api, onClose, onSaved, onReload }) {
  const profile = operation === 'profile';
  const reset = operation === 'reset';
  const { label, description } = lifecycleActions[operation];
  const title = reset && account.reset ? 'Reissue credential reset' : label;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = values.get('password');
    const name = values.get('name')?.trim();
    if (profile && (name.length < 2 || /[\p{Cc}\p{Cf}]/u.test(name))) {
      setError({ message: 'Enter a valid name.' });
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setError({ message: 'Enter your current password.' });
      return;
    }
    form.elements.password.value = '';
    setBusy(true);
    setError(null);
    try {
      const result = await api('/administrator-accounts/' + account.id + '/lifecycle/' + operation, {
        method: 'POST',
        data: { password, version: account.version, ...(profile ? { name } : { reason: values.get('reason') }) },
      });
      onSaved(result);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <ManagementDialog title={title} onClose={onClose} busy={busy}>
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1 text-sm">
        <p className="font-semibold">{account.name}</p>
        <p className="wrap-anywhere text-adm-muted">{account.email} ({account.employeeCode})</p>
        {description && <p>{description}</p>}
      </div>
      {profile ? <label className="block space-y-1 text-sm">Name
        <input name="name" className={field} defaultValue={account.name} autoFocus required minLength={2} maxLength={150} />
      </label> : <label className="block space-y-1 text-sm">Reason
        <select name="reason" className={field} defaultValue="" required autoFocus>
          <option value="">Select a reason</option>
          {(reset ? resetReasons : lifecycleReasons).map(reason => <option key={reason}>{reason}</option>)}
        </select>
      </label>}
      <label className="block space-y-1 text-sm">Confirm your current password
        <input name="password" type="password" autoComplete="current-password" className={field} required />
      </label>
      {error && <p role="alert" className="text-sm text-red-300">{error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {error?.cause?.status === 409 && <button type="button" className={action} onClick={onReload}>Reload account</button>}
        <button type="submit" className={primary} disabled={busy || error?.cause?.status === 409}>
          {busy ? 'Saving...' : title}
        </button>
      </div>
    </form>
  </ManagementDialog>;
}
