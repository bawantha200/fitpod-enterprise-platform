import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAdminSession } from './adminSessionContext.js';
import { adminPersistentMode, adminPersistentProtocol } from './adminAuthApi.js';

import PortalLogin, { PortalLoginEmail, PortalLoginPassword, PortalLoginSubmit } from '../../shared/components/PortalLogin';

const messages = {
  unauthorized: 'Invalid email or password.',
  forbidden: 'This account does not have access to the Admin Portal.',
  input: 'Check your email and password and try again.',
  limited: 'Too many login attempts. Please wait before trying again.',
  unavailable: 'Admin login is temporarily unavailable. Please try again.',
  network: 'Could not reach the Admin login service. Check your connection and try again.',
  response: 'We could not verify your Admin identity. Please try again.',
  configuration: 'Admin login is unavailable with the current portal configuration.',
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
          ? 'Use the staff account previously used to log in here, finish server logout, or use a separate browser profile.'
          : 'Use the staff account previously used to log in here, or open a new tab to log in with a different account.'
        : messages[failure.kind] || messages.unavailable);
      if (failure.retryAt) setRetryAt(failure.retryAt);
    }
  }

  return (
    <PortalLogin mode="admin" title="Admin Login" category="MANAGEMENT CONSOLE"
      headline={['Control.', 'Manage.', 'Move forward.']} icon={ShieldCheck}
      description="One intelligent workspace for managing your fitness business, people and operations."
      subtitle="Access your management workspace.">
      {snapshot.localSignOut && <div className="portal-login-note mb-4">
        <p role="status">
          {adminPersistentMode && adminPersistentProtocol === 'browser-v1' ? 'Logged out locally in this browser.' : 'Logged out in this tab.'}
          {' '}Server logout is still unconfirmed. Log in again to continue.
        </p>
        {adminPersistentMode && adminPersistentProtocol === 'browser-v1' &&
          <button type="button" onClick={session.logout} className="portal-login-link min-h-11">Retry server logout</button>}
      </div>}
      {snapshot.status === 'expired' && <p role="status" className="portal-login-note mb-4">
        Your session has expired due to inactivity. Please log in again.
      </p>}

      <form method="post" className="portal-login-form" onSubmit={submit} aria-busy={signingIn}>
        <PortalLoginEmail id="admin-email" maxLength={254} disabled={signingIn}
          value={email} onChange={event => setEmail(event.target.value)} />
        <PortalLoginPassword id="admin-password" visible={visible} onToggle={() => setVisible(value => !value)}
          disabled={signingIn} value={password} onChange={event => setPassword(event.target.value)} />
        {error && <p role="alert" className="portal-login-alert">
          {error}{retryAt && ` Try again after ${new Date(retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.`}
        </p>}
        <PortalLoginSubmit busy={signingIn} disabled={Boolean(retryAt)} />
      </form>
    </PortalLogin>
  );
}
