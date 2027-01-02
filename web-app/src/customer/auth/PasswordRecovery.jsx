import { requestPasswordReset } from './passwordRecoveryApi';
import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import auth from '../../shared/services/auth/authService';

function PasswordInput({ name, label }) {
  const [visible, setVisible] = useState(false);
  const [length, setLength] = useState(0);
  return <div>
    <label htmlFor={name}>{label}</label>
    <div className="relative mt-2">
      <input id={name} name={name} type={visible ? 'text' : 'password'} autoComplete="new-password"
        className="w-full rounded-xl border border-white/20 bg-black p-3 pr-14 focus:border-[#C6F135]" required minLength={8}
        onChange={event => setLength(event.target.value.length)} />
      <button type="button" className="absolute inset-y-0 right-0 px-4" aria-label={(visible ? 'Hide ' : 'Show ') + label}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={20} /> : <Eye size={20} />}</button>
    </div>
    {name === 'password' && length > 0 && <small role="status" className="block mt-2 text-zinc-300">
      {length < 8 ? 'Too short. Use at least 8 characters.' : length < 15 ? 'Minimum length met. A longer unique passphrase is stronger.' : 'Good length. Avoid reused or predictable passwords.'}
    </small>}
  </div>;
}

export default function PasswordRecovery({ reset = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [token] = useState(() => location.hash.slice(1));
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const invalid = expired || reset && !/^[\w-]{43}$/.test(token);
  useEffect(() => {
    if (reset && location.hash) navigate('/reset-password', { replace: true });
  }, [location.hash, navigate, reset]);
  useEffect(() => {
    if (!reset || !done) return;
    const timer = setTimeout(() => navigate('/login', { replace: true }), 2200);
    return () => clearTimeout(timer);
  }, [done, navigate, reset]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const { email, password, confirmPassword } = Object.fromEntries(new FormData(event.currentTarget));
    if (reset && password !== confirmPassword) return setIssue('Passwords do not match.');
    if (reset && (password.length < 8 || new TextEncoder().encode(password).length > 72))
      return setIssue('Use at least 8 characters and at most 72 UTF-8 bytes.');
    setBusy(true);
    setIssue('');
    try {
      if (reset) {
        const response = await axios.post('/api/auth/reset-password', { password, confirmPassword, token }, { timeout: 15000 });
        if (response.status !== 204) throw new Error('Unexpected reset response');
        auth.clearCustomerSession();
      } else await requestPasswordReset(email);
      setDone(true);
    } catch (error) {
      const status = error.response?.status;
      if (reset && status === 400) setExpired(true);
      else if (status === 404 || status === 503) setIssue('Password recovery is currently unavailable. Try again later.');
      else if (status === 429) setIssue('Too many attempts. Please try again later.');
      else setIssue('Could not confirm your request. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  return <main className="customer-login min-h-dvh flex items-center justify-center bg-[#050605] px-4 py-8 text-white">
    <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111311] p-6 sm:p-9">
      <strong className="text-[#C6F135]">.FitPod</strong>
      <h1 className="my-4 text-2xl font-bold">{reset ? 'Reset password' : 'Forgot password?'}</h1>
      {invalid ? <div><p role="alert">This link is invalid, expired or already used.</p>
        <Link to="/forgot-password" className="inline-block py-3 text-[#C6F135] underline">Request New Reset Link</Link></div>
        : done ? <p role="status">{reset ? 'Password reset. Returning to the Sign In page…'
          : 'Request received. If eligible, check your inbox and spam folder. Links expire after 15 minutes.'}</p>
          : <form className="space-y-5" onSubmit={submit}>
            {reset ? <><p>Choose a unique password with at least 8 characters. This signs you out on all devices.</p>
              <PasswordInput name="password" label="New password" />
              <PasswordInput name="confirmPassword" label="Confirm password" /></>
              : <><p>Enter your registered email to request a single-use link valid for 15 minutes.</p>
                <label className="block">Email address<input className="mt-2 w-full rounded-xl border border-white/20 bg-black p-3"
                type="email" name="email" required maxLength={254} autoComplete="email" /></label></>}
            {issue && <p role="alert" className="text-red-300">{issue}</p>}
            <button disabled={busy} className="w-full rounded-xl bg-[#C6F135] p-3 font-bold text-black disabled:opacity-60">
              {busy ? 'Please wait…' : reset ? 'Reset password' : 'Send reset link'}
            </button>
          </form>}
      <Link to="/login" className="mt-5 inline-block py-3 text-[#C6F135] underline">Back to Sign In</Link>
    </section>
  </main>;
}
