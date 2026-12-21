import { Navigate, useLocation } from 'react-router-dom';
import { adminWorkspaces, readAdminWorkspace, resolveAdminWorkspace } from './adminMenu';

export default function AdminWorkspaceEntry({ to }) {
  const { pathname, search, hash, state } = useLocation();
  const workspace = resolveAdminWorkspace(pathname, state?.adminWorkspace, readAdminWorkspace());
  return <Navigate to={{ pathname: to ?? adminWorkspaces[workspace].dashboard, search, hash }} replace />;
}
