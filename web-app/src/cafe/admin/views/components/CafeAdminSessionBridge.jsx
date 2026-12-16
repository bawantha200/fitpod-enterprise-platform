import { useMemo } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAdminSession } from '../../../../admin/viewmodels/adminSessionContext.js';
import { safeAdminReturnPath } from '../../../../admin/models/adminReturnPath.js';
import { CAFE_ROLES } from '../../../common/constants/cafeRoles.js';
import { CafeSessionContext } from '../../../common/viewmodels/CafeSessionProvider.jsx';
import { cafeRoleForAdminUser } from '../../viewmodels/cafeAdminRole.js';

export default function CafeAdminSessionBridge() {
  const { snapshot } = useAdminSession();
  const location = useLocation();
  const role = cafeRoleForAdminUser(snapshot.user);
  const value = useMemo(() => ({ role: CAFE_ROLES.ADMIN, isDevSession: false, switchDevRole() {} }), []);

  if (!role) {
    const returnTo = safeAdminReturnPath(location.pathname + location.search + location.hash);
    return <Navigate to="/admin/login" replace state={{ returnTo }} />;
  }

  return (
    <CafeSessionContext.Provider value={value}>
      <Outlet />
    </CafeSessionContext.Provider>
  );
}
