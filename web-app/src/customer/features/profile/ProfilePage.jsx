import { requestPasswordReset } from '../../auth/passwordRecoveryApi';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { Activity, ChevronRight, KeyRound, LoaderCircle, MailCheck, Edit3, Eye, EyeOff, Lock, LogOut, ShieldCheck, User, X } from 'lucide-react';
import auth from '../../../shared/services/auth/authService';
import GoogleSignIn from '../../auth/GoogleSignIn';
import { ageOn, bmiCategories, bmiFor, calendarToday, measurementValue, normalizePhone } from './profileModel';
import ProfilePhoto from './ProfilePhoto';
import { FriendsSummary } from './Friends';
import './profile.css';

const empty = 'Not provided';
const verifySave = import.meta.env.DEV && import.meta.env.VITE_CUSTOMER_IDENTITY_ONLY === 'true';

async function confirmSave(id, saved, fields) {
  try {
    const fresh = await auth.getCustomerProfile();
    return fresh?.id === id && fields.every(field => Object.hasOwn(saved, field) && fresh[field] === saved[field]);
  } catch {
    return false;
  }
}
const errorMessage = (error, fallback) => error.response?.data?.message || error.message || fallback;

function Dialog({ title, onClose, busy, children }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog className="fp-profile-dialog" ref={dialog} aria-labelledby="profile-dialog-title" onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    {!busy && <button type="button" className="fp-profile-close" onClick={onClose} aria-label="Close dialog"><X size={20} /></button>}
    <h2 id="profile-dialog-title">{title}</h2>
    {children}
  </dialog>;
}

function Feedback({ issue, success }) {
  return <>{issue && <p className="fp-profile-error" role="alert">{issue}</p>}
    {success && <p className="fp-profile-success" role="status">{success}</p>}</>;
}

function ProfileRecovery({ profile }) {
  const [state, setState] = useState('idle');
  const [seconds, setSeconds] = useState(0);
  const pending = useRef(false);
  const eligible = profile.canChangePassword && profile.email;
  const busy = state === 'sending';
  const accepted = state === 'accepted';

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function request() {
    if (pending.current || seconds || !eligible) return;
    pending.current = true;
    setState('sending');
    try {
      await requestPasswordReset(profile.email, { profile: true });
      setState('accepted');
      setSeconds(120);
    } catch (error) {
      const status = error.response?.status;
      if (status === 429) {
        const retry = Number(error.response.headers?.['retry-after']);
        setSeconds(Number.isInteger(retry) && retry > 0 ? retry : 120);
        setState('limited');
      } else {
        setState([404, 503].includes(status) ? 'unavailable' : 'failed');
      }
    } finally {
      pending.current = false;
    }
  }

  return <>
    <button type="button" onClick={request} disabled={!eligible || busy || seconds > 0} aria-busy={busy}>
      {busy ? <LoaderCircle className="motion-safe:animate-spin" size={20} /> : <KeyRound size={20} />}
      <span>{busy ? 'Requesting reset link…' : accepted ? 'Resend reset link' : 'Forgot Password'}
        <small>{!eligible ? 'Recovery requires an existing password and registered email.'
          : seconds ? 'Try again in ' + seconds + 's' : 'Recover or reset your account password'}</small>
      </span><ChevronRight size={18} />
    </button>
    {accepted && <aside role="status" className="fp-recovery">
      <strong><MailCheck size={20} /> Check your email</strong>
      Request accepted. If eligible, check your inbox and spam folder for a link valid for 15 minutes.
    </aside>}
    {state === 'limited' && seconds > 0 && <p role="alert" className="fp-profile-error">Please wait before requesting another link.</p>}
    {state === 'unavailable' && <p role="alert" className="fp-profile-error">Password recovery is currently unavailable. You’re still signed in.</p>}
    {state === 'failed' && <p role="alert" className="fp-profile-error">We couldn’t confirm your request. Check your inbox before trying again.</p>}
  </>;
}

function SetPasswordDialog({ onClose }) {
  const navigate = useNavigate();
  const session = useRef(auth.getToken());
  const [grant, setGrant] = useState(null);
  const [checking, setChecking] = useState(false);
  const [expired, setExpired] = useState(false);
  const verify = useCallback(async (idToken, nonceProof, signal) => {
    if (!session.current || session.current !== auth.getToken()) throw new Error('Session changed.');
    const result = await auth.passwordSetup('verify', { idToken, nonceProof }, signal);
    if (!signal.aborted && session.current === auth.getToken()) setGrant(result);
  }, []);
  const retry = useCallback(() => {
    setExpired(true);
    setGrant(null);
  }, []);
  if (!grant) return <Dialog title="Set Password" onClose={onClose} busy={false}>
    <p>Verify the Google account linked to your FitPod profile. You’ll then have two minutes to choose a password.</p>
    {expired && <Feedback issue="Verification expired or could not be completed. Verify again." />}
    <div className="mt-5"><GoogleSignIn onBusyChange={setChecking} verifyPassword={verify} disabled={checking} /></div>
    <div className="fp-profile-actions"><button onClick={onClose}>Cancel</button></div>
  </Dialog>;
  return <PasswordDialog grant={grant} onExpire={retry} onClose={onClose} onChanged={() => {
    if (auth.getToken() !== session.current) return;
    // The session guard can redirect before navigate() carries route state.
    sessionStorage.setItem('fitpod-password-established', String(Date.now() + 30000));
    auth.clearCustomerSession();
    navigate('/login', { replace: true });
  }} />;
}

function PasswordDialog({ onClose, onChanged, grant, onExpire }) {
  const [shown, setShown] = useState({});
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const pending = useRef(false);
  useEffect(() => {
    if (!grant) return;
    const timer = setTimeout(() => { if (!pending.current) onExpire(); }, grant.expiresIn);
    return () => clearTimeout(timer);
  }, [grant, onExpire]);
  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    const { currentPassword, newPassword, confirmation } = Object.fromEntries(new FormData(event.currentTarget));
    if (newPassword !== confirmation) return setIssue('The new passwords do not match.');
    if (new TextEncoder().encode(newPassword).length > 72) return setIssue('The new password must be no more than 72 UTF-8 bytes.');
    pending.current = true;
    setBusy(true);
    setIssue('');
    try {
      if (grant) {
        const result = await auth.passwordSetup('complete', { authorization: grant.authorization, newPassword, confirmation });
        if (!result?.established) throw new Error('Password setup was not confirmed.');
      } else await auth.changeCustomerPassword({ currentPassword, newPassword });
      onChanged();
    } catch (error) {
      if (grant) onExpire();
      else setIssue(errorMessage(error, 'Could not change the password.'));
    }
    finally { pending.current = false; setBusy(false); }
  }
  return <Dialog title={grant ? "Set Password" : "Change password"} onClose={onClose} busy={busy}>
    <p>{grant ? 'Google verified. Use at least 8 characters. Saving signs you out on all devices.' : 'Use at least 8 characters. You’ll sign in again after changing your password.'}</p>
    <form onSubmit={submit}>
      { [['currentPassword', 'Current password'], ['newPassword', 'New password'], ['confirmation', 'Confirm new password']].slice(grant ? 1 : 0).map(([key, label]) => (
        <div key={key} className="fp-profile-password">
          <label htmlFor={key}>{label}</label>
          <input id={key} name={key} type={shown[key] ? 'text' : 'password'} autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'}
            minLength={key === 'currentPassword' ? undefined : 8} required disabled={busy} />
          <button type="button" aria-label={`${shown[key] ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-controls={key}
            onClick={() => setShown(previous => ({ ...previous, [key]: !previous[key] }))}>
            {shown[key] ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      )) }
      <Feedback issue={issue} />
      <div className="fp-profile-actions">
        <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="fp-profile-primary" disabled={busy}>{busy ? 'Saving…' : grant ? 'Set Password' : 'Change password'}</button>
      </div>
    </form>
  </Dialog>;
}

const personalDraft = profile => ({ name: profile.name, phone: profile.phone || '', code: profile.phone ? '' : '+94', dateOfBirth: profile.dateOfBirth || '' });

function LinkGoogleDialog({ onClose, onLinked }) {
  const [canLink, setCanLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const password = useRef(null);
  const originalSession = useRef(auth.getToken());
  const linkAccount = useCallback(async (credential, proof, signal) => {
    if (!originalSession.current || auth.getToken() !== originalSession.current) throw new Error('Session changed.');
    await auth.linkGoogleWeb(credential, proof, password.current.value, signal);
    if (!signal.aborted) onLinked();
  }, [onLinked]);

  return <Dialog title="Link Google" onClose={onClose} busy={busy}>
    <p>Enter your current FitPod password, then choose the Google account to link.</p>
    <label htmlFor="google-link-password">Current password</label>
    <input id="google-link-password" type="password" autoComplete="current-password" ref={password}
      disabled={busy} onChange={event => setCanLink(event.target.value.length > 0
        && new TextEncoder().encode(event.target.value).length <= 72)} />
    <GoogleSignIn disabled={!canLink} onBusyChange={setBusy} linkAccount={linkAccount} />
  </Dialog>;
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const { refreshCustomer } = useOutletContext();
  const [profile, setProfile] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState(null);
  const [measure, setMeasure] = useState({ height: '', weight: '' });
  const [personalFeedback, setPersonalFeedback] = useState({});
  const [measureFeedback, setMeasureFeedback] = useState({});
  const [modal, setModal] = useState('');
  const [googleLinked, setGoogleLinked] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const onGoogleLinked = useCallback(() => {
    setProfile(previous => ({ ...previous, signInMethods: [...new Set([...previous.signInMethods, 'Google'])] }));
    setGoogleLinked(true);
    setRetry(value => value + 1);
    setModal('');
  }, []);

  useEffect(() => {
    const request = new AbortController();
    auth.getCustomerProfile(request.signal).then(data => {
      if (request.signal.aborted) return;
      setProfile(data);
      setMeasure({ height: data.height ?? '', weight: data.weight ?? '' });
      if (auth.updateCustomerSession(data.id, data.name)) refreshCustomer();
    }).catch(error => {
      if (!request.signal.aborted) setLoadError(errorMessage(error, 'Could not load your profile.'));
    });
    return () => request.abort();
  }, [retry, refreshCustomer]);

  async function savePersonal(event) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setPersonalFeedback({});
    try {
      const name = draft.name.trim();
      if (name.length < 2 || name.length > 150 || /\p{Cc}/u.test(name)) throw new Error('Enter a full name of 2 to 150 characters.');
      const unchanged = draft.phone === (profile.phone || '') && draft.code === personalDraft(profile).code;
      const phone = unchanged ? profile.phone : normalizePhone(draft.code, draft.phone);
      if (draft.dateOfBirth && ageOn(draft.dateOfBirth) === null) throw new Error('Enter a valid date of birth.');
      const saved = await auth.saveCustomerProfile({ name, phone, dateOfBirth: draft.dateOfBirth || null });
      const confirmed = verifySave && await confirmSave(profile.id, saved, ['name', 'phone', 'dateOfBirth']);
      setProfile(saved);
      setDraft(null);
      if (auth.updateCustomerSession(saved.id, saved.name)) refreshCustomer();
      setPersonalFeedback(verifySave && !confirmed
        ? { issue: 'Save accepted, but verification failed. Reload Profile to check your details.' }
        : { success: confirmed ? 'Profile saved and verified in production.' : 'Profile saved.' });
    } catch (error) { setPersonalFeedback({ issue: errorMessage(error, 'Could not save your profile.') }); }
    finally { pending.current = false; setSaving(false); }
  }

  async function saveMeasurements(event) {
    event.preventDefault();
    if (pending.current) return;
    const height = measurementValue(measure.height);
    const weight = measurementValue(measure.weight);
    if (!height || !weight) {
      setMeasureFeedback({ issue: 'Enter positive height and weight up to 999.99 with at most two decimal places.' });
      return;
    }
    pending.current = true;
    setModal('measurements');
    setMeasureFeedback({});
    try {
      const saved = await auth.saveCustomerMeasurements({ height, weight });
      const confirmed = verifySave && await confirmSave(profile.id, saved, ['height', 'weight']);
      setProfile(previous => ({ ...previous, ...saved }));
      setMeasure(saved);
      setMeasureFeedback(verifySave && !confirmed
        ? { issue: 'Save accepted, but verification failed. Reload Profile to check your measurements.' }
        : { success: confirmed ? 'Measurements saved and verified in production.' : 'Measurements saved.' });
    } catch (error) { setMeasureFeedback({ issue: errorMessage(error, 'Could not save your measurements.') }); }
    finally { pending.current = false; setModal(''); }
  }

  const [logoutError, setLogoutError] = useState('');
  async function logout() {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setLogoutError('');
    try {
      await auth.logout();
      navigate('/login', { replace: true });
    } catch {
      setLogoutError('Sign-out was not confirmed. Check your connection and try again.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  if (loadError) return <main className="fp-profile"><h1>Profile</h1><p role="alert">{loadError}</p>
    <button type="button" onClick={() => { setLoadError(''); setRetry(value => value + 1); }}>Try again</button></main>;
  if (!profile) return <main className="fp-profile"><h1>Profile</h1><p role="status">Loading your profile…</p></main>;

  const age = ageOn(draft ? draft.dateOfBirth : profile.dateOfBirth);
  const bmi = bmiFor(measure.height, measure.weight, ageOn(profile.dateOfBirth));
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  const status = { verified: 'Verified', unverified: 'Unverified' }[profile.emailVerificationStatus] || 'Verification status unknown';

  return <main className="fp-profile">
    <h1>Profile</h1>
    <div className="fp-profile-grid">
      <div className="fp-profile-stack">
        <section className="fp-profile-card" aria-labelledby="profile-personal">
          <div className="fp-profile-heading"><h2 id="profile-personal"><User size={20} /> Personal information</h2>
            {profile.accountStatus === 'ACTIVE' && <span className="fp-profile-badge">Active account</span>}</div>
          <ProfilePhoto key={profile.id} initials={initials} />
          {draft ? <form onSubmit={savePersonal}>
            <div className="fp-profile-fields">
              <label>Full name<input required minLength={2} maxLength={150} disabled={saving} value={draft.name}
                onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
              <label>Country code<input type="tel" placeholder="+94" maxLength={4} disabled={saving} value={draft.code}
                onChange={event => setDraft({ ...draft, code: event.target.value })} /></label>
              <label>Phone number<input type="tel" maxLength={25} disabled={saving} value={draft.phone}
                onChange={event => setDraft({ ...draft, phone: event.target.value })} /></label>
              <label>Date of birth<input type="date" max={calendarToday()} disabled={saving} value={draft.dateOfBirth}
                onChange={event => setDraft({ ...draft, dateOfBirth: event.target.value })} /></label>
              <div><span>Age</span><strong>{age ?? empty}</strong></div>
            </div>
            <div className="fp-profile-actions"><button type="button" disabled={saving} onClick={() => { setDraft(null); setPersonalFeedback({}); }}>Cancel</button>
              <button className="fp-profile-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></div>
          </form> : <>
            <dl className="fp-profile-fields">
              <div><dt>Full name</dt><dd>{profile.name}</dd></div>
              <div><dt>Phone number</dt><dd>{profile.phone || empty}</dd></div>
              <div><dt>Date of birth</dt><dd>{profile.dateOfBirth || empty}</dd></div>
              <div><dt>Age</dt><dd>{age ?? empty}</dd></div>
            </dl>
            <button type="button" className="fp-profile-edit" onClick={() => { setDraft(personalDraft(profile)); setPersonalFeedback({}); }}><Edit3 size={16} /> Edit profile</button>
          </>}
          <dl className="fp-profile-email"><dt>Email address</dt>
            <dd>{profile.email ?? profile.pendingContactEmail ?? empty} <span className="fp-profile-badge" data-verification={profile.emailVerificationStatus ?? 'unknown'}>{status}</span></dd></dl>
          {status === 'Unverified' && <p className="fp-profile-caption">Email verification is currently unavailable.</p>}
          <Feedback {...personalFeedback} />
        </section>

        <section className="fp-profile-card" aria-labelledby="profile-security">
          <h2 id="profile-security"><ShieldCheck size={20} /> Account security</h2>
          <div className="fp-security">
            <div><User size={20} /><span>Sign-in Methods<small>{profile.signInMethods.join(' and ') || 'Unavailable'}</small></span>
              {profile.canChangePassword && !profile.signInMethods.includes('Google') &&
                <button type="button" onClick={() => setModal('linkGoogle')}>Link Google</button>}
            </div>
            {profile.canChangePassword && <button type="button" onClick={() => setModal('password')}>
              <Lock size={20} /><span>Change Password<small>Update your current password</small></span><ChevronRight size={18} />
            </button>}
            {profile.canSetPassword ? <button type="button" onClick={() => setModal('establish')}>
              <KeyRound size={20} /><span>Set Password<small>Verify with Google to add password sign-in</small></span><ChevronRight size={18} />
            </button> : <ProfileRecovery profile={profile} />}
          </div>
          {googleLinked && <Feedback success="Google linked to your FitPod account." />}
        </section>
      </div>

      <div className="fp-profile-stack">
        <section className="fp-profile-card fp-profile-measurements" aria-labelledby="profile-measurements">
          <h2 id="profile-measurements"><Activity size={20} /> Body measurements</h2>
          <form onSubmit={saveMeasurements}>
            <div className="fp-profile-fields">
              <label>Height (cm)<input type="number" inputMode="decimal" min="0.01" max="999.99" step="0.01" placeholder="Not recorded"
                required value={measure.height} onChange={event => setMeasure({ ...measure, height: event.target.value })} /></label>
              <label>Weight (kg)<input type="number" inputMode="decimal" min="0.01" max="999.99" step="0.01" placeholder="Not recorded"
                required value={measure.weight} onChange={event => setMeasure({ ...measure, weight: event.target.value })} /></label>
            </div>
            <div className="fp-profile-bmi" aria-live="polite"><span>BMI</span><strong>{bmi?.display ?? '—'}</strong>
              {bmi?.category && <span className="fp-profile-badge" style={{ color: bmi.category.color }}>{bmi.category.label}</span>}
              {!bmi && <p className="fp-profile-caption">Enter height and weight to calculate BMI.</p>}
              {bmi && !bmi.category && <p className="fp-profile-caption">Adult BMI categories apply from age 18. A saved date of birth is required to show a category.</p>}
            </div>
            <div className="fp-profile-scale" aria-label="Adult BMI scale">
              {bmiCategories.map(category => <div key={category.label}><span style={{ background: category.color }} />{category.label}</div>)}
              {bmi?.category && <span className="fp-profile-marker" aria-hidden="true" style={{ left: `${bmi.position}%` }} />}
            </div>
            <p className="fp-profile-caption">BMI is a general health screening indicator and does not represent a medical diagnosis.</p>
            <Feedback {...measureFeedback} />
            <button className="fp-profile-primary" disabled={saving || modal === 'measurements'}>Save changes</button>
          </form>
        </section>
        <FriendsSummary />
      </div>
    </div>
    <div className="fp-profile-tools"><Link to="/contact">Customer support</Link>
      <button className="fp-logout" type="button" disabled={saving || Boolean(modal)} onClick={() => setModal('logout')}><LogOut size={17} /> Logout</button></div>
    {modal === 'establish' && <SetPasswordDialog onClose={() => setModal('')} />}
    {modal === 'password' && <PasswordDialog onClose={() => setModal('')} onChanged={() => { auth.clearCustomerSession(); navigate('/login', { replace: true }); }} />}
    {modal === 'linkGoogle' && <LinkGoogleDialog onClose={() => setModal('')} onLinked={onGoogleLinked} />}
    {modal === 'logout' && <Dialog title="Log out of FitPod?" busy={saving} onClose={() => setModal('')}><p>You can sign in again whenever you are ready.</p>
      <Feedback issue={logoutError} />
      <div className="fp-profile-actions"><button type="button" disabled={saving} onClick={() => setModal('')}>Cancel</button>
        <button type="button" className="fp-logout" disabled={saving} onClick={logout}>{saving ? 'Signing out…' : 'Confirm logout'}</button></div></Dialog>}
    {modal === 'measurements' && <Dialog title="Saving measurements" busy><p role="status">Saving your height and weight…</p></Dialog>}
  </main>;
}
