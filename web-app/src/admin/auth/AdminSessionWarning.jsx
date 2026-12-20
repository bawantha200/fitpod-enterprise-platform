import { ShieldAlert } from 'lucide-react';
import AdminDialog from '../../shared/components/Dialog.jsx';

const button = 'min-h-11 rounded-lg px-4 py-2.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-adm-lime disabled:opacity-55';

export default function AdminSessionWarning({ snapshot, session }) {
  const { seconds, continuing, activityError } = snapshot;
  const time = [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  const announcement = seconds === 60 || seconds === 30 || seconds === 10
    ? `Your session expires in ${seconds} seconds.` : '';
  return (
    <AdminDialog labelledBy="admin-session-warning-title" describedBy="admin-session-warning-description" dismissible={false}>
      <section className="rounded-xl border border-adm-line bg-adm-side p-5 shadow-2xl sm:p-7">
        <ShieldAlert className="mb-3 size-6 text-adm-lime" aria-hidden="true" />
        <h2 id="admin-session-warning-title" className="text-xl font-extrabold">Session Expiring</h2>
        <p id="admin-session-warning-description" className="mt-2 text-sm leading-relaxed text-adm-muted">
          You've been inactive for a while. Your session will expire shortly for your security.
        </p>
        <p className="my-4 text-3xl font-bold tabular-nums text-adm-lime" role="timer" aria-label="Time until session expires">{time}</p>
        <span className="sr-only" aria-live="polite">{announcement}</span>
        {activityError && <p role="alert" className="mb-4 text-sm text-adm-muted">We could not continue your session. Try again before it expires.</p>}
        <div className="grid gap-2 sm:flex sm:justify-end">
          <button type="button" data-dialog-focus className={button + ' bg-adm-lime text-black'} disabled={continuing}
            onClick={session.continueSession}>{continuing ? 'Continuing…' : 'Continue Session'}</button>
          <button type="button" className={button + ' border border-adm-line text-white'} onClick={session.logout}>Sign Out</button>
        </div>
      </section>
    </AdminDialog>
  );
}
