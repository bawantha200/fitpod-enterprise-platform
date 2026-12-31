import { NavLink, Outlet } from 'react-router-dom';
import { canOpenAdminPath } from '../../../../auth/adminPermissions.js';
import { useAdminSession } from '../../../../auth/adminSessionContext.js';

const tabs = [
  { path: '/admin/cafe/menu', label: 'Menu Items' },
  { path: '/admin/cafe/categories', label: 'Categories' },
];

export default function CafeManagementLayout() {
  const { snapshot: { user } } = useAdminSession();
  return (
    <div className="min-w-0">
      <nav aria-label="Cafe management" className="mb-5 flex flex-wrap gap-2 border-b border-adm-line pb-3">
        {tabs.filter(tab => canOpenAdminPath(user, tab.path)).map(({ path, label }) => (
          <NavLink key={path} to={path} className={({ isActive }) =>
            'rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-adm-lime ' +
            (isActive ? 'bg-adm-chip text-adm-lime' : 'text-adm-muted hover:text-white')
          }>
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
