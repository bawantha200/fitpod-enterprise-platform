import { useEffect, useState } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useAdminSession } from '../../viewmodels/adminSessionContext.js';
import { adminPersistentMode, adminPersistentProtocol } from '../../models/adminAuthApi.js';

const inputClass = 'h-12 w-full rounded-lg border border-adm-line bg-black px-3 text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:opacity-60';

const messages = {
  unauthorized: 'Invalid email or password.',
  forbidden: 'This account does not have access to the Admin Portal.',
  input: 'Check your email and password and try again.',
  limited: 'Too many sign-in attempts. Please wait before trying again.',
  unavailable: 'Admin sign-in is temporarily unavailable. Please try again.',
  network: 'Could not reach the Admin sign-in service. Check your connection and try again.',
  response: 'We could not verify your Admin identity. Please try again.',
  configuration: 'Admin sign-in is unavailable with the current portal configuration.',
  coordination: 'Enable browser storage and use a browser with Web Locks, then retry.',
};

export default function AdminLoginPage() {
  const { session, snapshot } = useAdminSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(null);
  const signingIn = snapshot.status === 'signing-in';

  useEffect(() => {
    if (!retryAt) return;
    let timer;
    const check = () => {
      const delay = retryAt - Date.now();
      if (delay <= 0) setRetryAt(null);
      else timer = window.setTimeout(check, Math.min(delay, 2_147_483_647));
    };
    timer = window.setTimeout(check, Math.min(Math.max(0, retryAt - Date.now()), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [retryAt]);

  async function submit(event) {
    event.preventDefault();
    if (signingIn || (retryAt && Date.now() < retryAt)) return;
    if (!email.trim() || !password || new TextEncoder().encode(password).length > 72) {
      setError('Enter your email and a password of up to 72 UTF-8 bytes.');
      return;
    }
    setError('');
    setPassword('');
    setVisible(false);
    try {
      await session.login({ email, password });
    } catch (failure) {
      if (failure.kind === 'cancelled') return;
      setError(failure.status === 409
        ? adminPersistentMode && adminPersistentProtocol === 'browser-v1'
          ? 'Use the staff account previously signed in here, finish server sign-out, or use a separate browser profile.'
          : 'Use the staff account previously signed in here, or open a new tab to sign in with a different account.'
        : messages[failure.kind] || messages.unavailable);
      if (failure.retryAt) setRetryAt(failure.retryAt);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-black px-4 py-8 text-white sm:px-8">
      <section aria-labelledby="admin-login-title" className="w-full max-w-md overflow-hidden rounded-2xl border border-adm-line bg-adm-side shadow-2xl">
        <div aria-hidden="true" className="h-1 bg-adm-lime" />
        <div className="p-5 sm:p-9">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-lg bg-adm-lime text-xl font-black text-black">F</span>
            <span className="text-xl font-extrabold tracking-tight">FitPod</span>
          </div>
          <h1 id="admin-login-title" className="mt-7 text-2xl font-extrabold tracking-tight sm:text-3xl">Admin Portal</h1>
          <p className="mt-2 text-sm text-adm-muted">Sign in with your FitPod staff account.</p>
          {snapshot.localSignOut && <div className="mt-4 text-sm text-adm-muted">
            <p role="status">
              {adminPersistentMode && adminPersistentProtocol === 'browser-v1' ? 'Signed out locally in this browser.' : 'Signed out in this tab.'}
              {' '}Server sign-out is still unconfirmed. Sign in again to continue.
            </p>
            {adminPersistentMode && adminPersistentProtocol === 'browser-v1' &&
              <button type="button" onClick={session.logout}
                className="mt-1 min-h-11 rounded-md text-sm font-bold text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime">
                Retry server sign-out
              </button>}
          </div>}
          {snapshot.status === 'expired' && <p role="status" className="mt-4 text-sm text-adm-muted">
            Your session has expired due to inactivity. Please sign in again.
          </p>}

          <form method="post" className="mt-7 space-y-4" onSubmit={submit} aria-busy={signingIn}>
            <div>
              <label htmlFor="admin-email" className="mb-2 block text-sm font-semibold">Email</label>
              <input className={inputClass} id="admin-email" name="email" type="email" autoComplete="username"
                autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={signingIn}
                value={email} onChange={event => setEmail(event.target.value)} />
            </div>
            <div>
              <label htmlFor="admin-password" className="mb-2 block text-sm font-semibold">Password</label>
              <div className="relative">
                <input className={inputClass + ' pr-14'} id="admin-password" name="password" type={visible ? 'text' : 'password'}
                  autoComplete="current-password" required disabled={signingIn} value={password} onChange={event => setPassword(event.target.value)} />
                <button type="button" aria-label="Show password" aria-pressed={visible} disabled={signingIn}
                  onClick={() => setVisible(!visible)} className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-md text-adm-muted hover:text-white focus-visible:outline-2 focus-visible:outline-adm-lime">
                  {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>
            {error && <p role="alert" className="rounded-lg border border-adm-red/35 bg-adm-red-bg px-3 py-2 text-sm text-white">
              {error}{retryAt && ` Try again after ${new Date(retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.`}
            </p>}
            <button type="submit" disabled={signingIn || Boolean(retryAt)}
              className="min-h-12 w-full rounded-lg bg-adm-lime px-4 text-sm font-extrabold text-black hover:bg-lime-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime disabled:opacity-55">
              {signingIn ? 'Signing in…' : 'Sign In to Admin Portal'}
            </button>
          </form>
          <p className="mt-6 flex items-center gap-2 border-t border-adm-line pt-4 text-xs text-adm-muted">
            <LockKeyhole aria-hidden="true" size={14} /> Authorized personnel only
          </p>
        </div>
      </section>
    </main>
  );
}
