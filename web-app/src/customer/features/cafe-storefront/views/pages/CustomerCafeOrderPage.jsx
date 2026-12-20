import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MAX_QUANTITY_PER_ITEM } from '../../../../../shared/models/cafeOrderLimits.js';
import { formatCurrency } from '../../../../../shared/utils/formatCurrency.js';
import QuantityStepper from '../../../../../shared/components/QuantityStepper';
import useCafeCart from '../../viewmodels/useCafeCart';
import useCafeMenuViewModel from '../../viewmodels/useCafeMenuViewModel';
import CafeItemCard from '../components/CafeItemCard';
import ItemDetailsDialog from '../components/ItemDetailsDialog';

function CartSummary({ cart }) {
  return (
    <section aria-labelledby="cafe-cart-title" className="rounded-2xl border border-[#303030] bg-[#171717] p-5">
      <h2 id="cafe-cart-title" className="text-xl font-bold">Your cart</h2>
      {!cart.lines.length && <p className="mt-3 text-[#a0a0a0]">Your cart is empty.</p>}
      <ul className="my-3 divide-y divide-[#303030]">
        {cart.lines.map(({ item, quantity }) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p>{item.name}</p><p className="text-sm text-[#a0a0a0]">{formatCurrency(item.price * quantity)}</p></div>
            <QuantityStepper
              min={0}
              max={MAX_QUANTITY_PER_ITEM}
              label={item.name}
              value={quantity}
              onDecrease={() => cart.changeQuantity(item, -1)}
              onIncrease={() => cart.changeQuantity(item, 1)}
            />
          </li>
        ))}
      </ul>
      <p className="font-bold">Subtotal {formatCurrency(cart.subtotal)}</p>
      <p className="mt-2 text-sm text-[#a0a0a0]">Online checkout is currently unavailable. Your cart stays open while you browse this ordering page.</p>
    </section>
  );
}

function CafeMenu({ cart }) {
  const menu = useCafeMenuViewModel();
  const [selectedItem, setSelectedItem] = useState(null);
  return (
    <>
      <div className="my-5 flex flex-wrap items-end gap-4">
        <label className="grid gap-1">Category
          <select className="rounded-lg border border-[#303030] bg-[#171717] p-2" value={menu.selectedCategoryId} onChange={(event) => menu.setSelectedCategoryId(event.target.value)}>
            {menu.categoryTabs.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Search menu
          <input className="rounded-lg border border-[#303030] bg-[#171717] p-2" value={menu.searchText} onChange={(event) => menu.setSearchText(event.target.value)} />
        </label>
        {menu.hasActiveFilters && <button type="button" className="p-2 text-[#b6ff00]" onClick={menu.resetFilters}>Clear filters</button>}
      </div>
      {menu.isLoading ? <p role="status">Loading café menu…</p> : menu.loadError ? (
        <div role="alert"><p>{menu.loadError}</p><button type="button" className="text-[#b6ff00]" onClick={menu.reload}>Try again</button></div>
      ) : menu.visibleItems.length === 0 ? <p>No menu items found.</p> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {menu.visibleItems.map((item) => <CafeItemCard key={item.id} item={item} quantityInCart={cart.quantityOf(item.id)} onOpen={setSelectedItem} onChangeQuantity={cart.changeQuantity} />)}
        </div>
      )}
      {selectedItem && <ItemDetailsDialog key={selectedItem.id} item={selectedItem} categoryName={menu.categoryNames[selectedItem.categoryId]} onClose={() => setSelectedItem(null)} />}
    </>
  );
}

export default function CustomerCafeOrderPage({ showCart = false }) {
  const cart = useCafeCart();
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Café menu</h1>
        <nav aria-label="Café ordering" className="flex gap-4 text-[#b6ff00]">
          <Link to="/cafe">Café storefront</Link>
          {showCart ? <Link to="/cafe-order">Browse menu</Link> : <Link to="/cafe-order/cart">Cart ({cart.itemCount})</Link>}
        </nav>
      </div>
      {showCart ? <CartSummary cart={cart} /> : <CafeMenu cart={cart} />}
    </main>
  );
}
