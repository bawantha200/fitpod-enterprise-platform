import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import StaffBrand from '../components/StaffBrand';
import { useStaffSession } from './staffSessionContext';

const inputClass = 'w-full rounded-lg border border-adm-line bg-adm-side px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-adm-lime';

function destinationFor(location) {
  const destination = location.state?.returnTo;
  if (typeof destination?.pathname !== 'string'
    || !/^\/staff\/(?!login(?:\/|$))[a-z0-9/_-]*$/i.test(destination.pathname)) return '/staff/dashboard';
  return { pathname: destination.pathname,
    search: typeof destination.search === 'string' && destination.search.startsWith('?') ? destination.search : '',
    hash: typeof destination.hash === 'string' && destination.hash.startsWith('#') ? destination.hash : '' };
}

export default function StaffLoginPage() {
  const { session, status, login, logout } = useStaffSession();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  if (session) return <Navigate replace to={destinationFor(location)} />;
  async function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setMessage('');
    try {
      await login({ email: fields.get('email'), password: fields.get('password') });
    } catch (error) {
      setMessage(error.status === 401 ? 'The email or password is incorrect.' : error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-black p-4 text-white">
      <section className="w-full max-w-md space-y-5 rounded-2xl border border-adm-line bg-adm-card p-6">
        <StaffBrand />
        <h1 className="text-2xl font-bold">Staff Portal sign-in</h1>
        {status === 'logoutPending' ? (
          <div>
            <p role="status">Sign-out could not be verified.</p>
            <button type="button" className="mt-2 text-adm-lime underline" onClick={logout}>Retry sign-out</button>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={submit} aria-busy={busy}>
            <label className="block space-y-1 text-sm">
              <span>Email address</span>
              <input className={inputClass} name="email" type="email" autoComplete="username" required maxLength={255} />
            </label>
            <div className="space-y-1">
              <label htmlFor="staff-password" className="text-sm">Password</label>
              <div className="relative">
                <input id="staff-password" className={inputClass + ' pr-12'} name="password"
                  type={visible ? 'text' : 'password'} autoComplete="current-password" required />
                <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-adm-muted focus-visible:outline-2 focus-visible:outline-adm-lime">
                  {visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                </button>
              </div>
            </div>
            {message && <p role="alert" className="text-sm text-adm-red">{message}</p>}
            {status === 'unavailable' && !message && <p role="status" className="text-sm text-adm-muted">Staff authentication is currently unavailable.</p>}
            <button disabled={busy || status === 'checking'} className="w-full rounded-lg bg-adm-lime p-2.5 font-semibold text-black disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-white">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        )}
        <Link to="/staff/setup" className="inline-block text-sm text-adm-lime underline">Have a Staff setup code?</Link>
      </section>
    </main>
  );
}
