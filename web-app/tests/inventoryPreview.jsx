// Isolated component fixture. Never import this entry from a Staff route.
import { MemoryRouter, NavLink, Routes, Route } from 'react-router-dom';
import { StaffSessionContext } from '../src/staff/auth/staffSessionContext';
import { staffFeatures } from '../src/staff/staffMenu';
import { seedDb, menuItems } from '../src/staff/features/inventory-management/models/seedData';
import InventoryProvider from '../src/staff/features/inventory-management/viewmodels/InventoryProvider';
import InventoryContext from '../src/staff/features/inventory-management/viewmodels/InventoryContext';
import useInventory from '../src/staff/features/inventory-management/viewmodels/useInventory';
import '../src/index.css';
import Overview from '../src/staff/features/inventory-management/views/pages/OverviewPage';
import RawMaterials from '../src/staff/features/inventory-management/views/pages/RawMaterialsPage';
import Recipes from '../src/staff/features/inventory-management/views/pages/RecipesPage';
import Purchases from '../src/staff/features/inventory-management/views/pages/PurchasesPage';
import Stock from '../src/staff/features/inventory-management/views/pages/StockPage';
import Wastage from '../src/staff/features/inventory-management/views/pages/WastagePage';
import Alerts from '../src/staff/features/inventory-management/views/pages/AlertsPage';
import Reports from '../src/staff/features/inventory-management/views/pages/ReportsPage';

const views = { overview: Overview, materials: RawMaterials, recipes: Recipes, purchases: Purchases,
  stock: Stock, wastage: Wastage, alerts: Alerts, reports: Reports };
const pages = staffFeatures.filter(f => f.group === 'inventory');

function Workspace() {
  const data = useInventory();
  const value = {
    ...data, available: true, can: () => true, allowAdjustment: true, allowMetadata: true, allowExport: true,
    menuItems: data.menuItems.map(item => ({ ...item, sellingPrice: item.price, categoryName: item.categoryName ?? item.category })),
  };
  return <InventoryContext.Provider value={value}>
    <div className="min-h-screen bg-black text-white lg:grid lg:grid-cols-[236px_minmax(0,1fr)]">
      <aside className="bg-adm-side p-4 lg:min-h-screen">
        <div className="mb-5 px-2 text-2xl font-extrabold"><span className="text-adm-lime">.</span>FitPod</div>
        <p className="mb-3 px-2 text-xs uppercase tracking-widest text-adm-muted">Inventory operations</p>
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {pages.map(({page,path,label,icon:Icon}) => <NavLink key={page} to={path}
            className={({isActive}) => 'flex shrink-0 items-center gap-3 rounded-lg px-3 py-3 text-sm ' +
              (isActive ? 'bg-adm-lime font-semibold text-black' : 'text-white hover:bg-adm-panel')}>
            <Icon size={17} />{label}
          </NavLink>)}
        </nav>
      </aside>
      <main className="min-w-0 p-4 md:p-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-adm-line pb-3 text-xs text-adm-muted">
          <span><b className="text-adm-orange">Offline preview</b> · Sample data only. Changes reset on reload.</span>
          <button className="text-adm-lime" onClick={() => window.location.reload()}>Reset preview</button>
        </div>
        <Routes>{pages.map(({page,path}) => <Route key={page} path={path} Component={views[page]} />)}</Routes>
        {data.toast && <div role="status" className="fixed right-5 bottom-5 rounded-xl border border-adm-line bg-adm-panel p-4 text-sm shadow-xl">{data.toast.message}</div>}
      </main>
    </div>
  </InventoryContext.Provider>;
}

export default function InventoryPreview({page = 'overview'}) {
  return <MemoryRouter initialEntries={['/staff/inventory/' + page]}>
    <StaffSessionContext.Provider value={{ session: null }}>
      <InventoryProvider initial={() => ({ ...seedDb(), menuItems })} actor="Preview Staff" can={() => true}><Workspace /></InventoryProvider>
    </StaffSessionContext.Provider>
  </MemoryRouter>;
}
