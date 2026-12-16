import { CAFE_ROLES } from '../../common/constants/cafeRoles.js';

/** Map only the verified shared Admin identity to Café's presentation role. */
export function cafeRoleForAdminUser(user) {
  return user?.userType === 'STAFF' && user?.role === 'ADMIN' ? CAFE_ROLES.ADMIN : null;
}
