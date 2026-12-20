import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { canAccessStaffFeature } from '../staffMenu';
import { useStaffSession } from './staffSessionContext';

export function RequireStaffSession() {
  const { session, status } = useStaffSession();
  const { pathname, search, hash } = useLocation();
  if (status === 'checking') return <p role="status" className="p-6">Checking Staff session…</p>;
  return session ? <Outlet /> : <Navigate to="/staff/login" replace state={{ returnTo: { pathname, search, hash } }} />;
}

export function StaffUnavailable({ denied = false }) {
  return (
    <section className="space-y-3">
      <h1 className="text-2xl font-bold">{denied ? 'Staff access denied' : 'Staff page unavailable'}</h1>
      <p className="text-adm-muted">{denied ? 'Your permissions do not include this feature.' : 'This page is not part of the Staff Portal.'}</p>
      <Link className="text-adm-lime underline" to="/staff/dashboard">Back to Staff Dashboard</Link>
    </section>
  );
}

export function StaffFeatureAccess({ feature, children }) {
  const { session } = useStaffSession();
  return canAccessStaffFeature(feature, session.permissions) ? children : <StaffUnavailable denied />;
}
