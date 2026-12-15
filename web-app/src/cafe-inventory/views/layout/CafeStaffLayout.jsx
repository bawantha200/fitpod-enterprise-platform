import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell, BellRing, BookOpen, Boxes, FileText, LayoutDashboard, LogOut,
  Menu, Receipt, ShoppingCart, Trash2, ArrowLeftRight, TrendingUp, X,
} from 'lucide-react';
import InventoryProvider from '../../viewmodels/InventoryProvider';
import useInventory from '../../viewmodels/useInventory';
import { BASE_PATH, CURRENT_STAFF, menuGroups } from '../../config/moduleConfig';

const icons = {
  overview: LayoutDashboard, materials: Boxes, recipes: BookOpen, purchases: ShoppingCart,
  stock: ArrowLeftRight, wastage: Trash2, alerts: BellRing, profit: TrendingUp,
  expenses: Receipt, reports: FileText,
};

const allItems = menuGroups.flatMap((g) => g.items);

function Sidebar({ onNavigate }) {
  const { openAlertCount } = useInventory();
  return (
    <div className="flex h-full flex-col px-4 py-5">
      <div className="mb-6 flex items-center gap-2 px-1">
        <div className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-adm-lime font-black text-black">F</div>
        <span className="text-xl font-extrabold">FitPod</span>
      </div>
      <div className="mb-5 px-1">
        <p className="text-[11px] font-semibold text-white">Cafe staff workspace</p>
        <p className="mt-0.5 text-[11px] text-adm-muted">Colombo · Demo workspace</p>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto" aria-label="Cafe staff">
        {menuGroups.map((g) => (
          <div key={g.title}>
            <p className="mb-1.5 px-2 text-[11px] text-adm-muted">{g.title}</p>
            <div className="space-y-0.5">
              {g.items.map((item) => {
                const Icon = icons[item.key];
                return (
                  <NavLink
                    key={item.key}
                    to={`${BASE_PATH}/${item.path}`}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `relative flex items-center gap-3 rounded-md px-2 py-2.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-adm-lime ${
                        isActive
                          ? 'bg-[#191919] font-semibold text-adm-lime before:absolute before:-left-4 before:bottom-1 before:top-1 before:w-[3px] before:rounded-full before:bg-adm-lime'
                          : 'text-adm-muted hover:bg-adm-chip hover:text-white'
                      }`
                    }
                  >
                    <Icon size={15} />
                    <span className="flex-1">{item.label}</span>
                    {item.key === 'alerts' && openAlertCount > 0 && (
                      <span className="rounded-full bg-adm-orange px-1.5 text-[10px] font-bold text-black">{openAlertCount}</span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-4 border-t border-adm-line pt-4">
        <p className="mb-2 px-1 text-[11px] text-adm-muted">One pod. Your space.</p>
        <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-xs text-adm-muted hover:text-white">
          <LogOut size={15} /> Logout
        </button>
      </div>
    </div>
  );
}

function Shell() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { openAlertCount, toast } = useInventory();
  const current = allItems.find((i) => pathname.startsWith(`${BASE_PATH}/${i.path}`));
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

  return (
    <div className="flex min-h-screen bg-black text-white">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-adm-line bg-adm-side print:hidden lg:block">
        <Sidebar />
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-adm-line bg-adm-side">
            <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="absolute right-3 top-4 text-adm-muted">
              <X size={18} />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-[60px] items-center justify-between gap-3 border-b border-adm-line px-4 print:hidden md:px-7">
          <div className="flex items-center gap-3">
            <button type="button" aria-label="Open menu" onClick={() => setOpen(true)} className="text-adm-muted hover:text-white lg:hidden">
              <Menu size={20} />
            </button>
            <div>
              <h1 className="text-sm font-medium">{current ? current.label : 'Cafe inventory'}</h1>
              <p className="text-[11px] text-adm-muted">{today}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 md:gap-4">
            <span className="hidden rounded-md bg-adm-chip px-2 py-1 text-[10px] font-semibold text-adm-muted sm:inline">● DEMO</span>
            <button
              type="button"
              aria-label={`Alerts, ${openAlertCount} open`}
              onClick={() => navigate(`${BASE_PATH}/alerts`)}
              className="relative text-adm-muted hover:text-white"
            >
              <Bell size={18} />
              {openAlertCount > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-adm-orange px-1 text-[9px] font-bold text-black">{openAlertCount}</span>}
            </button>
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-adm-chip text-[11px] font-semibold">{CURRENT_STAFF.initials}</span>
              <div className="hidden sm:block">
                <p className="text-xs font-semibold">{CURRENT_STAFF.name}</p>
                <p className="text-[11px] text-adm-muted">{CURRENT_STAFF.roleLabel}</p>
              </div>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>

      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-5 left-1/2 z-[60] -translate-x-1/2 print:hidden">
          <div className={`rounded-lg border px-4 py-2.5 text-[13px] font-semibold shadow-xl ${toast.tone === 'warn' ? 'border-[#4a3a20] bg-adm-amber-bg text-adm-orange' : 'border-[#26452f] bg-adm-green-bg text-adm-green'}`}>
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}

export default function CafeStaffLayout() {
  return (
    <InventoryProvider>
      <Shell />
    </InventoryProvider>
  );
}

