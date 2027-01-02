import { useState } from 'react';
import { Link } from 'react-router-dom';
import StaffBrand from '../components/StaffBrand';
import { staffRequest } from './staffApi';
import { passwordGuidance, passwordIssue } from './operationalStaffPassword';

const field = 'w-full rounded-lg border border-adm-line bg-adm-side px-3 py-2 focus-visible:outline-2 focus-visible:outline-adm-lime';

export default function StaffSetupPage() {
  const [pending,setPending] = useState(false);
  const [done,setDone] = useState(false);
  const [error,setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const password = fields.get('password');
    const confirmation = fields.get('confirmation');
    const issue = passwordIssue(password, confirmation);
    if (issue) {
      setError(issue);
      return;
    }
    setPending(true);
    setError('');
    try {
      await staffRequest('/auth/setup',{method:'POST',body:{
        code:fields.get('code').trim(),password,confirmation,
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
      {done ? <p role="status">Your password is ready. Log in to the Staff Portal.</p> :
        <form className="space-y-4" onSubmit={submit} aria-busy={pending}>
          <label className="block space-y-1 text-sm"><span>One-time setup code</span><input className={field} name="code" autoComplete="one-time-code" spellCheck={false} required maxLength={43} /></label>
          <label className="block space-y-1 text-sm"><span>New password</span><input className={field} name="password" type="password" autoComplete="new-password" required aria-describedby="staff-setup-password-guidance" /></label>
          <p id="staff-setup-password-guidance" className="text-sm text-adm-muted">{passwordGuidance}</p>
          <label className="block space-y-1 text-sm"><span>Confirm password</span><input className={field} name="confirmation" type="password" autoComplete="new-password" required /></label>
          {error && <p role="alert" className="text-adm-red">{error}</p>}
          <button disabled={pending} className="w-full rounded-lg bg-adm-lime p-2.5 font-semibold text-black disabled:opacity-60">{pending ? 'Saving…' : 'Set password'}</button>
        </form>}
      <Link to="/staff/login" className="text-sm text-adm-lime underline">Back to Login</Link>
    </section>
  </main>;
}
