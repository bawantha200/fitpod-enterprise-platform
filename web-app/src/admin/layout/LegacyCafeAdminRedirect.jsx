import { Navigate, useLocation } from 'react-router-dom';
import { canonicalCafeAdminPath } from '../adminCafePaths.js';

export default function LegacyCafeAdminRedirect() {
  const { pathname, search, hash } = useLocation();
  const canonical = canonicalCafeAdminPath(pathname);
  return <Navigate to={canonical ? canonical + search + hash : '/admin/cafe/menu'} replace />;
}
