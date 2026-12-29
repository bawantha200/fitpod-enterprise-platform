import { useEffect, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { useDemoPass, stamp, message } from '../viewmodels/useDemoPass';
import './digitalPass.css';

function Session({ id }) {
  const { pass, state, countdown, active, phase, history, request, retry, enabled, outcome } = useDemoPass(id);
  const [visible, reveal] = useState(false);
  if (!pass) return <p role="status">Checking access…</p>;
  const OpenIcon = phase === 'UNLOCKED' ? LockOpen : Lock;
  return <>
    <div className="demo-lock" data-phase={phase} role="status">
      <OpenIcon aria-hidden="true" /> Demo · {phase}
    </div>
    <strong>{message(state)}</strong>
    {pass.podName && <p>{pass.podName} · {pass.podNumber ?? pass.podId}<br />
      {stamp(pass.bookingStart)} – {stamp(pass.bookingEnd)} (Colombo)</p>}
    <p>{countdown}</p>
    {active && <button type="button" onClick={() => reveal(!visible)}>
      {visible ? pass.passcode + ' · Hide' : 'Reveal passcode'}
    </button>}
    <p role="status">{outcome}</p>
    <button type="button" disabled={!enabled} onClick={request}>Request Pod Access</button>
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
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const hide = () => { if (document.hidden) setOpen(false); };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  return <section id="access-pass" className="bk-pass demo-pass" aria-label="Smart Pod Access">
    <h3>Digital access pass</h3>
    <strong>DEMO MODE · Simulated door only</strong>
    <p>Booking {id}</p>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Close access pass' : 'Open access pass & history'}
    </button>
    {open && <Session id={id} />}
  </section>;
}
