import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Bell, LogOut } from 'lucide-react';
import { adminMenu } from '../../models/adminMenu';

// Temporary. Later this will come from the login system (Module 1).
const currentUser = {
  name: 'Amaya Fernando',
  initials: 'AF',
  role: 'admin', // try 'cafe_staff' to see a shorter menu
  roleLabel: 'Administrator',
};

function AdminLayout() {
  const { pathname } = useLocation();

  const visibleMenu = adminMenu.filter((item) =>
    item.roles.includes(currentUser.role)
  );
  const currentPage = adminMenu.find((item) => pathname.startsWith(item.path));

  const today = new Date().toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex min-h-screen bg-black text-white">
      {/* Sidebar */}
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-neutral-800 bg-neutral-950 p-4">
        <div className="mb-5 flex items-center gap-2 px-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-lime-400 font-black text-black">
            F
          </span>
          <span className="text-lg font-bold">FitPod</span>
        </div>

        <div className="mb-4 px-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
            Operations workspace
          </p>
          <p className="text-xs text-neutral-400">Colombo · Demo workspace</p>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto">
          {visibleMenu.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                `block rounded-md border-l-2 px-3 py-2 text-sm ${
                  isActive
                    ? 'border-lime-400 text-lime-400'
                    : 'border-transparent text-neutral-300 hover:text-white'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 border-t border-neutral-800 pt-4">
          <p className="mb-3 px-2 text-xs text-neutral-500">One pod. Your space.</p>
          <button className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-neutral-300 hover:text-white">
            <LogOut size={16} />
            Logout
          </button>
        </div>
      </aside>

      {/* Right side: top bar + page content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-neutral-800 px-8 py-3">
          <div>
            <h1 className="text-sm font-semibold">
              {currentPage ? currentPage.label : 'Admin'}
            </h1>
            <p className="text-xs text-neutral-500">{today}</p>
          </div>

          <div className="flex items-center gap-4">
            <span className="rounded-md bg-neutral-800 px-2.5 py-1 text-xs text-neutral-300">
              ● DEMO
            </span>
            <button
              aria-label="Notifications"
              className="text-neutral-400 hover:text-white"
            >
              <Bell size={18} />
            </button>
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-neutral-800 text-xs font-semibold">
                {currentUser.initials}
              </span>
              <div>
                <p className="text-sm font-medium leading-tight">{currentUser.name}</p>
                <p className="text-xs text-neutral-500">{currentUser.roleLabel}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;