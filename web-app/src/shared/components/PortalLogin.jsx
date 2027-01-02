import { Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import './portalLogin.css';

export default function PortalLogin({ mode, title, category, headline, description, subtitle, icon: Icon, children }) {
  const titleId = mode + '-login-title';
  return (
    <main className="portal-login" data-portal={mode}>
      <div className="portal-login-atmosphere" aria-hidden="true"><span /><span /></div>
      <div className="portal-login-composition">
        <div className="portal-login-brand">
          <div className="portal-login-wordmark"><span>.</span>FitPod</div>
          <div className="portal-login-enterprise">ENTERPRISE</div>
          <div className="portal-login-editorial">
            <p className="portal-login-category">{category}</p>
            <p className="portal-login-headline">
              {headline.map(line => <span key={line}>{line}</span>)}
            </p>
            <p className="portal-login-description">{description}</p>
            <p className="portal-login-security"><ShieldCheck size={17} aria-hidden="true" />Authorized personnel only</p>
          </div>
        </div>
        <section className="portal-login-card" aria-labelledby={titleId}>
          <div className="portal-login-emblem"><Icon size={24} strokeWidth={1.7} aria-hidden="true" /></div>
          <h1 id={titleId}>{title}</h1>
          <p className="portal-login-subtitle">{subtitle}</p>
          {children}
          <p className="portal-login-restricted"><LockKeyhole size={14} aria-hidden="true" />Restricted access</p>
        </section>
      </div>
      <footer className="portal-login-footer">© {new Date().getFullYear()} FitPod Enterprise</footer>
    </main>
  );
}

export function PortalLoginEmail({ id, ...props }) {
  return (
    <div className="portal-login-field">
      <label htmlFor={id}>Email address</label>
      <div className="portal-login-input">
        <Mail size={17} aria-hidden="true" className="portal-login-input-icon" />
        <input {...props} id={id} name="email" type="email" autoComplete="username" autoCapitalize="none"
          spellCheck={false} placeholder="you@example.com" required />
      </div>
    </div>
  );
}

export function PortalLoginPassword({ id, visible, onToggle, disabled, ...props }) {
  return (
    <div className="portal-login-field">
      <label htmlFor={id}>Password</label>
      <div className="portal-login-input portal-login-input-password">
        <LockKeyhole size={17} aria-hidden="true" className="portal-login-input-icon" />
        <input {...props} id={id} name="password" type={visible ? 'text' : 'password'} autoComplete="current-password"
          placeholder="Enter your password" required disabled={disabled} />
        <button type="button" className="portal-login-visibility" aria-controls={id}
          aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}
          disabled={disabled} onClick={onToggle}>
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function PortalLoginSubmit({ busy, disabled }) {
  return (
    <button type="submit" className="portal-login-submit" disabled={busy || disabled}>
      {busy && <LoaderCircle size={17} className="portal-login-spinner" aria-hidden="true" />}
      {busy ? 'Logging in…' : 'Log In'}
    </button>
  );
}
