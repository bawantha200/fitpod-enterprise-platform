import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { field, primary } from '../../staff-management/views/ManagementFields';
import { ADMIN_PASSWORD_MINIMUM, readSetupFragment, validSetupPassword } from '../setupPolicy';

export default function AdministratorPasswordSetupPage({ reset = false }) {
  const token = useRef(null);
  const [state, setState] = useState('checking');
  const [error, setError] = useState('');
  useEffect(() => {
    if (token.current === null) token.current = readSetupFragment(window.location, window.history);
    setState(token.current ? 'ready' : 'invalid');
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (state !== 'ready') return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = data.get('password');
    const confirmation = data.get('confirmation');
    if (!validSetupPassword(password, confirmation)) {
      setError(`Use matching passwords with at least ${ADMIN_PASSWORD_MINIMUM} characters and at most 72 UTF-8 bytes.`);
      return;
    }
    form.reset();
    setState('saving');
    setError('');
    try {
      const response = await fetch(reset ? '/api/administrator-setup/reset' : '/api/administrator-setup', {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: token.current, password, confirmation }),
      });
      if (response.status === 204 || response.status === 400) {
        token.current = '';
        setState(response.status === 204 ? 'complete' : 'invalid');
      } else {
        setError('This link is temporarily unavailable. Try again shortly.');
        setState('ready');
      }
    } catch {
      setError('The result could not be confirmed. Try logging in with your new password before retrying setup.');
      setState('ready');
    }
  }

  return <main className="min-h-dvh bg-adm-side px-4 py-12 text-white">
    <section className="mx-auto max-w-md space-y-4 rounded-xl border border-adm-line bg-adm-card p-6">
      <h1 className="text-xl font-bold">{reset ? 'Reset your administrator password' : 'Set up your administrator account'}</h1>
      {state === 'checking' && <p role="status">Checking your link...</p>}
      {state === 'invalid' && <p role="alert">This link is invalid, expired, or already used. Ask your Super Admin for help.</p>}
      {state === 'complete' && <p role="status">{reset
        ? 'Your password was updated. Contact your Super Admin if your account is suspended.'
        : 'Your account is active. You can now log in.'}</p>}
      {['ready', 'saving'].includes(state) && <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-adm-muted">Choose a password with at least {ADMIN_PASSWORD_MINIMUM} characters.</p>
        <label className="block space-y-1 text-sm">New password
          <input name="password" type="password" autoComplete="new-password" className={field} required />
        </label>
        <label className="block space-y-1 text-sm">Confirm password
          <input name="confirmation" type="password" autoComplete="new-password" className={field} required />
        </label>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <button type="submit" disabled={state === 'saving'} className={primary}>{state === 'saving' ? 'Saving...' : reset ? 'Reset password' : 'Activate account'}</button>
      </form>}
      <Link to="/admin/login" className="inline-block text-sm text-adm-lime underline">Back to Login</Link>
    </section>
  </main>;
}
