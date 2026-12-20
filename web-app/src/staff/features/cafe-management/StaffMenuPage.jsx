import { Search } from 'lucide-react';
import MenuItemImage from '../../../shared/components/MenuItemImage';
import { formatCurrency } from '../../../shared/utils/formatCurrency';
import { useStaffMenu } from './useStaffMenu';

const field = 'min-w-0 rounded-lg border border-adm-line bg-adm-side px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-adm-lime';

export default function StaffMenuPage() {
  const menu = useStaffMenu();
  return (
    <section className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Menu &amp; Availability</h1>
        <p className="mt-1 text-sm text-adm-muted">Manage manual availability. Ingredient availability is checked separately when Inventory is integrated.</p>
      </header>
      {menu.loading ? <p role="status">Loading menu…</p> : menu.loadError ? (
        <div role="alert" className="space-y-2">
          <p>{menu.loadError}</p><button className="text-adm-lime underline" onClick={menu.reload}>Retry</button>
        </div>
      ) : (
        <>
          <p className="text-sm text-adm-muted">{menu.inStock} in stock · {menu.items.length - menu.inStock} out of stock</p>
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
            <label className={field + ' flex items-center gap-2'}>
              <Search size={17} aria-hidden="true" />
              <input value={menu.search} onChange={event => menu.setSearch(event.target.value)}
                placeholder="Search menu" aria-label="Search menu" className="w-full min-w-0 outline-none" />
            </label>
            <select className={field} aria-label="Category" value={menu.category} onChange={event => menu.setCategory(event.target.value)}>
              <option value="">All categories</option>
              {menu.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
            <select className={field} aria-label="Availability" value={menu.availability} onChange={event => menu.setFilter(event.target.value)}>
              <option value="">All availability</option>
              <option value="in">In Stock</option>
              <option value="out">Out of Stock</option>
            </select>
          </div>
          {menu.actionError && <p role="alert" className="text-adm-red">{menu.actionError}</p>}
          {menu.visible.length === 0 ? <p className="text-adm-muted">{menu.items.length ? 'No items match your filters.' : 'No menu items are available.'}</p> : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {menu.visible.map(item => (
                <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-adm-line bg-adm-card p-3">
                  <MenuItemImage item={item} className="size-14 rounded-lg" />
                  <div className="min-w-36 flex-1">
                    <h2 className="break-words font-semibold">{item.name}</h2>
                    <p className="text-sm text-adm-muted">{item.categoryName} · {formatCurrency(item.sellingPrice)}</p>
                    <p className={item.isAvailable ? 'text-sm text-adm-lime' : 'text-sm text-adm-muted'}>{item.isAvailable ? 'In Stock' : 'Out of Stock'}</p>
                  </div>
                  {menu.canEdit && <button type="button" disabled={menu.pending === item.id} aria-label={`Set ${item.name} ${item.isAvailable ? 'Out of Stock' : 'In Stock'}`}
                    className="rounded-lg border border-adm-line px-3 py-2 text-sm text-adm-lime focus-visible:outline-2 focus-visible:outline-adm-lime disabled:opacity-60"
                    onClick={() => menu.changeAvailability(item)}>
                    {menu.pending === item.id ? 'Saving…' : item.isAvailable ? 'Set Out of Stock' : 'Set In Stock'}
                  </button>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
