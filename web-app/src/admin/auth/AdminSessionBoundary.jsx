import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { safeAdminReturnPath } from './adminReturnPath.js';
import { useAdminSession } from './adminSessionContext.js';

const action = 'min-h-11 rounded-lg px-4 py-2 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-adm-lime';
const hasAccess = snapshot => Boolean(snapshot.user && ['signed-in', 'refreshing', 'expiring'].includes(snapshot.status));

function SessionNotice({ snapshot, session }) {
  const forbidden = snapshot.status === 'forbidden';
  const failed = snapshot.status === 'logout-failed';
  const checking = snapshot.status === 'signing-in';
  const recoverable = snapshot.status === 'recoverable';
  const restoring = ['initializing', 'restoring', 'refreshing'].includes(snapshot.status);
  const title = forbidden ? 'Access denied' : failed ? 'Server sign-out could not be confirmed'
    : recoverable ? 'Admin session temporarily unavailable' : restoring ? 'Checking your Admin session…'
      : checking ? 'Verifying your Admin identity…' : 'Signing out…';
  const message = forbidden ? 'This session no longer has access to the Admin Portal.'
    : failed ? 'Retry server sign-out, or sign out locally. Local sign-out does not revoke the session on the server.'
      : recoverable && snapshot.error.kind === 'coordination' ? 'Enable browser storage and use a browser with Web Locks, then retry.'
        : recoverable && snapshot.error.kind === 'configuration' ? 'The Admin session protocol configuration is unavailable.'
      : recoverable ? 'Try restoring this session again, or return to sign in.' : null;

  return (
    <main className="grid min-h-dvh place-items-center bg-black px-4 text-white">
      <div className="w-full max-w-md rounded-2xl border border-adm-line bg-adm-side p-6 sm:p-8">
        <div role={forbidden || failed || recoverable ? 'alert' : 'status'}>
          <h1 className="text-xl font-bold">{title}</h1>
          {failed && snapshot.error.kind === 'network' && <p className="mt-3 text-sm text-adm-muted">The Admin service could not be reached.</p>}
          {message && <p className="mt-3 text-sm text-adm-muted">{message}</p>}
          {recoverable && snapshot.error.retryAt && <p className="mt-3 text-sm text-adm-muted">
            Try again after {new Date(snapshot.error.retryAt).toLocaleTimeString()}.
          </p>}
        </div>
        {failed && (
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className={action + ' bg-adm-lime text-black'} onClick={session.logout}>Retry server sign-out</button>
            <button type="button" className={action + ' border border-adm-line'} onClick={session.signOutLocally}>Sign out locally</button>
          </div>
        )}
        {recoverable && (
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className={action + ' bg-adm-lime text-black'} onClick={session.retry}>Retry session</button>
            {!['coordination', 'configuration'].includes(snapshot.error.kind) &&
              <button type="button" className={action + ' border border-adm-line'} onClick={session.returnToSignIn}>Return to sign in</button>}
          </div>
        )}
        {forbidden && <button type="button" className={action + ' mt-6 bg-adm-lime text-black'} onClick={session.signOutLocally}>Return to sign in</button>}
      </div>
    </main>
  );
}

export function RequireAdminSession() {
  const { session, snapshot } = useAdminSession();
  const location = useLocation();
  if (hasAccess(snapshot) && snapshot.user.role === 'SYSTEM_ADMIN') {
    return (
      <main className="grid min-h-dvh place-items-center bg-black text-white">
        <div>
          <h1 className="mb-4 text-xl font-bold">System Admin</h1>
          <p className="mb-6">This account has access to technical operations through the API.</p>
          <button type="button" className={action + ' bg-adm-lime text-black'} onClick={session.logout}>Sign out</button>
        </div>
      </main>
    );
  }
  if (hasAccess(snapshot)) return <Outlet key={snapshot.sessionRef} />;
  if (!['signed-out', 'expired'].includes(snapshot.status)) return <SessionNotice snapshot={snapshot} session={session} />;
  const returnTo = safeAdminReturnPath(location.pathname + location.search + location.hash);
  return <Navigate to="/admin/login" replace state={{ returnTo }} />;
}

export function AdminLoginEntry() {
  const { session, snapshot } = useAdminSession();
  const location = useLocation();
  const returnTo = safeAdminReturnPath(location.state?.returnTo);
  if (hasAccess(snapshot)) return <Navigate to={returnTo} replace />;
  if (!['signed-out', 'signing-in', 'expired'].includes(snapshot.status)) {
    return <SessionNotice snapshot={snapshot} session={session} />;
  }
  return <Outlet />;
}
