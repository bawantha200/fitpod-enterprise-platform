import { useState } from 'react';
import { Link } from 'react-router-dom';
import StaffBrand from '../components/StaffBrand';
import { staffRequest } from './staffApi';

const field = 'w-full rounded-lg border border-adm-line bg-adm-side px-3 py-2 focus-visible:outline-2 focus-visible:outline-adm-lime';

export default function StaffSetupPage() {
  const [pending,setPending] = useState(false);
  const [done,setDone] = useState(false);
  const [error,setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setError('');
    const fields = new FormData(form);
    try {
      await staffRequest('/auth/setup',{method:'POST',body:{
        code:fields.get('code').trim(),password:fields.get('password'),confirmation:fields.get('confirmation'),
      }});
      form.reset();
      setDone(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }
  return <main className="grid min-h-dvh place-items-center bg-black p-4 text-white">
    <section className="w-full max-w-md space-y-5 rounded-2xl border border-adm-line bg-adm-card p-6">
      <StaffBrand />
      <h1 className="text-2xl font-bold">Set up your Staff password</h1>
      {done ? <p role="status">Your password is ready. Sign in to the Staff Portal.</p> :
        <form className="space-y-4" onSubmit={submit} aria-busy={pending}>
          <label className="block space-y-1 text-sm"><span>One-time setup code</span><input className={field} name="code" autoComplete="one-time-code" spellCheck={false} required maxLength={43} /></label>
          <label className="block space-y-1 text-sm"><span>New password</span><input className={field} name="password" type="password" autoComplete="new-password" required minLength={15} maxLength={72} /></label>
          <label className="block space-y-1 text-sm"><span>Confirm password</span><input className={field} name="confirmation" type="password" autoComplete="new-password" required minLength={15} maxLength={72} /></label>
          {error && <p role="alert" className="text-adm-red">{error}</p>}
          <button disabled={pending} className="w-full rounded-lg bg-adm-lime p-2.5 font-semibold text-black disabled:opacity-60">{pending ? 'Saving…' : 'Set password'}</button>
        </form>}
      <Link to="/staff/login" className="text-sm text-adm-lime underline">Back to Staff sign-in</Link>
    </section>
  </main>;
}
