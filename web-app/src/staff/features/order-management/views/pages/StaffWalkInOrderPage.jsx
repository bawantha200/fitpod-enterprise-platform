/**
 * StaffWalkInOrderPage.jsx  (View)
 * ------------------------------------------------------------------
 * Cafe Staff: create an order for a customer at the counter.
 * Covers the use cases: Select Walk-in Order Items, Specify Walk-in
 * Quantities, Add Walk-in Order Notes, Calculate Walk-in Order Total,
 * Review Walk-in Order and Submit Walk-in Order.
 * All logic is in useWalkInOrderViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import { Link } from 'react-router-dom';
import { useStaffSession } from '../../../../auth/staffSessionContext.js';
import { Check, Clock3, Search, ShoppingBag } from 'lucide-react';
import useWalkInOrderViewModel, { ALL_CATEGORIES } from '../../viewmodels/useWalkInOrderViewModel';
import WalkInMenuItemCard from '../components/WalkInMenuItemCard';
import WalkInOrderSummary from '../components/WalkInOrderSummary';
import ReviewWalkInOrderDialog from '../components/ReviewWalkInOrderDialog';
import { cafeTheme } from '../../../../../shared/constants/cafeTheme';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters';
import CafeOrderPromotionSummary from '../../../../../shared/components/cafe/CafeOrderPromotionSummary.jsx';

/** Shown after an order was submitted successfully. */
function OrderCreatedMessage({ order, onNewOrder, canReadOrders }) {
  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#b6ff00]">Café counter · saved order</p>
          <h1 className={`${cafeTheme.title} mt-2`}>Order confirmation</h1>
        </div>
        <button type="button" className={cafeTheme.buttonPrimary} onClick={onNewOrder}>New order</button>
      </div>
      <div className={`${cafeTheme.card} mt-6 max-w-3xl p-5 sm:p-7`} role="status">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#303030] pb-5">
          <div className="flex items-start gap-3">
            <span className="inline-flex rounded-full bg-[#b6ff00] p-2 text-black"><Check size={20} aria-hidden="true" /></span>
            <div>
              <h2 className="text-lg font-bold">Order #{order.orderNumber} saved</h2>
              <p className={`${cafeTheme.muted} mt-1`}>The Café backend accepted this walk-in order.</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#b6ff00]/30 bg-[#b6ff00]/10 px-3 py-1 text-xs font-semibold capitalize text-[#b6ff00]">
            <Clock3 size={14} aria-hidden="true" /> {order.status}
          </span>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div><p className="text-xs text-[#a0a0a0]">Customer</p><p className="mt-1 font-semibold">{order.customerName}</p></div>
          <div><p className="text-xs text-[#a0a0a0]">Order total</p><p className="mt-1 text-xl font-bold text-[#b6ff00]">{formatCurrency(order.total)}</p></div>
        </div>
        <ul className="mt-5 divide-y divide-[#303030] rounded-xl border border-[#303030] px-4">
          {order.items.map((item) => <li key={item.menuItemId} className="flex justify-between gap-4 py-3 text-sm">
            <span>{item.quantity} × {item.name}</span><span>{formatCurrency(item.unitPrice * item.quantity)}</span>
          </li>)}
        </ul>
        <CafeOrderPromotionSummary order={order} />
        <p className="mt-4 rounded-xl bg-[#101010] p-4 text-sm leading-6 text-[#a0a0a0]">
          Payment is handled separately at the counter. This order confirmation does not record or verify payment.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {canReadOrders && <Link to="/staff/cafe/orders" className={cafeTheme.buttonGhost}><ShoppingBag size={16} aria-hidden="true" /> View live orders</Link>}
        </div>
      </div>
    </section>
  );
}

export default function StaffWalkInOrderPage() {
  const { session } = useStaffSession();
  return <WalkInCounter key={session?.id} />;
}

export function WalkInRecovery({ vm }) {
  return (
    <section className={`${cafeTheme.card} max-w-2xl space-y-4 p-6`}>
      <h1 className={cafeTheme.title}>Walk-in orders paused</h1>
      <p role="alert">
        {vm.recovery === 'retained'
          ? 'Another submission was processed while this cart was open. This cart has been retained for review. Please check Live Orders or contact your supervisor before starting a new order.'
          : vm.recovery === 'waiting' || vm.recovery === 'blocked'
          ? 'Another submission could not be cleared safely. Wait for confirmation, or ask your supervisor to check the order. Do not submit it again.'
          : vm.recovery === 'unresolved'
          ? 'This order may already have been created. Please check Live Orders or contact your supervisor before submitting again.'
          : 'We can’t verify the saved order status on this device. Contact your supervisor before taking another order.'}
      </p>
      {vm.orderLines.length > 0 && (
        <div>
          <p>Customer: {vm.customerName}</p>
          <ul>{vm.orderLines.map(line => <li key={line.menuItemId}>{line.quantity} × {line.name}</li>)}</ul>
          {vm.notes && <p>Note: {vm.notes}</p>}
          {vm.promoCode && <p>Promotion: {vm.promoCode}</p>}
        </div>
      )}
      {vm.canReadOrders ? (
        <>
          <p>Missing from Live Orders? Contact your supervisor. The list alone cannot confirm whether the order was saved.</p>
          <Link to="/staff/cafe/orders" className={cafeTheme.buttonGhost}>View Live Orders</Link>
        </>
      ) : <p>Ask your supervisor to check the order for you.</p>}
    </section>
  );
}

function WalkInCounter() {
  const vm = useWalkInOrderViewModel();

  if (vm.recovery !== 'ready') return <WalkInRecovery vm={vm} />;
  if (vm.createdOrder) {
    return <OrderCreatedMessage order={vm.createdOrder} onNewOrder={vm.startNewOrder} canReadOrders={vm.canReadOrders} />;
  }

  const categoryTabs = [{ id: ALL_CATEGORIES, name: 'All' }, ...vm.categories];

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#b6ff00]">Café staff workspace</p>
          <h1 className={`${cafeTheme.title} mt-2 text-3xl`}>Café Counter</h1>
          <p className={`${cafeTheme.muted} mt-1`}>Build a walk-in order from the live catalogue and save it to the Café order queue.</p>
        </div>
        <span className="rounded-full border border-[#b6ff00]/25 bg-[#b6ff00]/10 px-3 py-1.5 text-xs font-semibold text-[#b6ff00]">Live catalogue</span>
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]">
        {/* Left: the menu */}
        <div>
          <div className="rounded-2xl border border-[#303030] bg-[#111] p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold">Menu selection</h2>
              <label htmlFor="walkin-search" className="relative w-full sm:max-w-xs">
                <span className="sr-only">Search the menu</span>
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#a0a0a0]" />
                <input
                  id="walkin-search"
                  type="search"
                  value={vm.searchText}
                  onChange={(event) => vm.setSearchText(event.target.value)}
                  placeholder="Find a product"
                  className={`${cafeTheme.input} pl-9`}
                />
              </label>
            </div>

            <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter menu by category">
              {categoryTabs.map((category) => {
                const isActive = vm.selectedCategoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => vm.setSelectedCategoryId(category.id)}
                    className={`shrink-0 rounded-lg border px-4 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00] ${
                      isActive
                        ? 'border-[#b6ff00] bg-[#b6ff00] text-black'
                        : 'border-[#303030] bg-[#171717] text-[#a0a0a0] hover:border-[#b6ff00] hover:text-white'
                    }`}
                  >
                    {category.name}
                  </button>
                );
              })}
            </div>
          </div>

          {vm.categoriesError && <div className="mt-3 rounded-xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 p-3 text-sm text-[#ff8c8c]">
            <p role="alert">Categories could not be loaded. Available products remain visible.</p>
            <button type="button" onClick={vm.reloadMenu} className="mt-2 font-semibold underline">Try again</button>
          </div>}

          <div className="mt-6">
            {vm.isLoadingMenu ? (
              <p className={cafeTheme.muted}>Loading the menu...</p>
            ) : vm.menuError ? (
              <div className={`${cafeTheme.card} max-w-md p-6`}>
                <p role="alert" className="text-sm text-[#ff6b6b]">{vm.menuError}</p>
                <button type="button" className={`${cafeTheme.buttonPrimary} mt-4`} onClick={vm.reloadMenu}>
                  Try again
                </button>
              </div>
            ) : vm.visibleMenuItems.length === 0 ? (
              <p className={cafeTheme.muted}>No menu items match your search.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {vm.visibleMenuItems.map((item) => (
                  <WalkInMenuItemCard
                    key={item.id}
                    item={item}
                    categoryName={vm.categoryNames[item.categoryId]}
                    quantityInOrder={vm.quantityInOrder(item.id)}
                    onAdd={vm.addItem}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: the order being built */}
        <WalkInOrderSummary
          lines={vm.orderLines}
          total={vm.orderTotal}
          canReview={vm.canReview}
          customerName={vm.customerName}
          notes={vm.notes}
          promoCode={vm.promoCode}
          onPromoCodeChange={vm.setPromoCode}
          onCustomerNameChange={vm.setCustomerName}
          onNotesChange={vm.setNotes}
          onChangeQuantity={vm.changeQuantity}
          onRemove={vm.removeItem}
          onClear={vm.clearOrder}
          onReview={vm.startReview}
        />
      </div>

      {vm.isReviewing && (
        <ReviewWalkInOrderDialog
          lines={vm.orderLines}
          total={vm.orderTotal}
          customerName={vm.customerName}
          notes={vm.notes}
          promoCode={vm.promoCode}
          onPromoCodeChange={vm.setPromoCode}
          isSubmitting={vm.isSubmitting}
          error={vm.submitError}
          onBack={vm.backToEditing}
          onSubmit={vm.canSubmit ? vm.submitOrder : undefined}
        />
      )}
    </section>
  );
}
