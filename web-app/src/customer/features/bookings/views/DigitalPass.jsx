import { useEffect, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { useDemoPass, stamp, message } from '../viewmodels/useDemoPass';
import auth from '../../../../shared/services/auth/authService';
import './digitalPass.css';

function Session({ id }) {
  const { pass, state, countdown, active, phase, history, request, retry, enabled, outcome, toggle } = useDemoPass(id);
  const visible = Boolean(active && pass?.passcode);
  const [notice, notify] = useState('');
  function show() { notify(''); toggle(); }
  async function copy() {
    if (!visible || Date.now() + pass.offset >= pass.end) return;
    try { await navigator.clipboard.writeText(pass.passcode); notify('Copied to clipboard'); }
    catch { notify('Clipboard unavailable.'); }
  }
  const windowText = Number.isFinite(pass?.start) && Number.isFinite(pass?.end)
    ? stamp(pass.start) + ' – ' + stamp(pass.end) : 'Unavailable';
  if (!pass) return <p role="status">Checking access…</p>;
  const OpenIcon = phase === 'UNLOCKED' ? LockOpen : Lock;
  return <>
    <div className="demo-lock" data-phase={phase} role="status">
      <OpenIcon aria-hidden="true" /> {pass.provider === 'MOCK' ? 'Simulated keypad' : 'Demo · ' + phase}
    </div>
    <strong>{message(state)}</strong>
    {pass.podName && <p>{pass.podName} · {pass.podNumber ?? pass.podId}<br />
      {windowText} (Colombo)</p>}
    <p>{countdown}</p>
    {active && <button type="button" disabled={phase === 'VERIFYING'} onClick={show}>
      {visible ? pass.passcode + ' · Hide' : 'Reveal passcode'}
    </button>}
    {active && <p>Enter every digit on the pod keypad, including leading zeros. Simulated codes cannot open a physical door.</p>}
    {visible && <><button type="button" onClick={copy}>Copy passcode</button><small role="status">{notice}</small></>}
    <p role="status">{outcome}</p>
    {pass.provider === 'DEMO' && <button type="button" disabled={!enabled} onClick={request}>Request Pod Access</button>}
    <button type="button" disabled={phase === 'VERIFYING'} onClick={retry}>Refresh access & history</button>
    <h3>My access history</h3>
    <small>This booking · current demo session</small>
    {history === null ? <p>Loading history…</p> : !history ? <p>History unavailable. Refresh to retry.</p>
      : !history.length ? <p>No access requests yet.</p> : history.map(row =>
        <details key={row.id}><summary>{stamp(row.at)} · {message(row.result)}</summary>
          <p>Demo · {row.podName} · {row.bookingId}<br />{message(row.reason)} · Colombo time</p>
        </details>)}
  </>;
}

export default function DigitalPass({ id }) {
  const [owner, setOwner] = useState(null);
  const identity = auth.getCurrentUser()?.id;
  const open = Boolean(identity && owner === identity);
  useEffect(() => {
    if (!open) return;
    const close = () => setOwner(null);
    const hide = () => { if (document.hidden) close(); };
    const events = ['pagehide','storage','fitpod-cafe-logout','fitpod-session-check'];
    events.forEach(event => window.addEventListener(event, close));
    const timer = setInterval(() => {
      if (auth.getCurrentUser()?.id !== owner) close();
    }, 300);
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearInterval(timer);
      events.forEach(event => window.removeEventListener(event, close));
      document.removeEventListener('visibilitychange', hide);
    };
  }, [open, owner]);
  return <section id="access-pass" className="bk-pass demo-pass" aria-label="Smart Pod Access">
    <h3>Digital access pass</h3>
    <strong>DEMO MODE · Simulated door only</strong>
    <p>Booking {id}</p>
    <button type="button" aria-expanded={open} onClick={() => setOwner(open ? null : identity)}>
      {open ? 'Close access pass' : 'Open access pass & history'}
    </button>
    {open && <Session key={id + ':' + owner} id={id} />}
  </section>;
}
