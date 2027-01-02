import { useRef, useState } from 'react';
import { BriefcaseBusiness } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import PortalLogin, { PortalLoginEmail, PortalLoginPassword, PortalLoginSubmit } from '../../shared/components/PortalLogin';
import { useStaffSession } from './staffSessionContext';

function destinationFor(location) {
  const destination = location.state?.returnTo;
  if (typeof destination?.pathname !== 'string'
    || !/^\/staff\/(?!login(?:\/|$))[a-z0-9/_-]*$/i.test(destination.pathname)) return '/staff/dashboard';
  return { pathname: destination.pathname,
    search: typeof destination.search === 'string' && destination.search.startsWith('?') ? destination.search : '',
    hash: typeof destination.hash === 'string' && destination.hash.startsWith('#') ? destination.hash : '' };
}

export default function StaffLoginPage() {
  const { session, status, notice, login, logout } = useStaffSession();
  const location = useLocation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [message, setMessage] = useState('');

  if (session) return <Navigate replace to={destinationFor(location)} />;
  async function submit(event) {
    event.preventDefault();
    if (submitting.current || status === 'checking') return;
    const fields = new FormData(event.currentTarget);
    submitting.current = true;
    setBusy(true);
    setMessage('');
    try {
      await login({ email: fields.get('email'), password: fields.get('password') });
    } catch (error) {
      setMessage(error.status === 401 ? 'The email or password is incorrect.' : error.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <PortalLogin mode="staff" title="Staff Login" category="OPERATIONS WORKSPACE"
      headline={['Connect.', 'Serve.', 'Keep moving.']} icon={BriefcaseBusiness}
      description="Your daily workspace for seamless café service, inventory and operations."
      subtitle="Access your staff workspace.">
      {notice && <p role="status" className="portal-login-note mb-4">{notice}</p>}
      {status === 'logoutPending' ? (
        <div className="portal-login-note">
          <p role="status">Logout could not be verified.</p>
          <button type="button" className="portal-login-link min-h-11" onClick={logout}>Retry Logout</button>
        </div>
      ) : (
        <form className="portal-login-form" onSubmit={submit} aria-busy={busy}>
          <PortalLoginEmail id="staff-email" maxLength={255} disabled={busy} />
          <PortalLoginPassword id="staff-password" visible={visible} disabled={busy}
            onToggle={() => setVisible(value => !value)} />
          {message && <p role="alert" className="portal-login-alert">{message}</p>}
          {status === 'unavailable' && !message && <p role="status" className="portal-login-note">Staff authentication is currently unavailable.</p>}
          <PortalLoginSubmit busy={busy} disabled={status === 'checking'} />
        </form>
      )}
      <Link to="/staff/setup" className="portal-login-link mt-2 inline-flex min-h-11 items-center">Have a Staff setup code?</Link>
    </PortalLogin>
  );
}
