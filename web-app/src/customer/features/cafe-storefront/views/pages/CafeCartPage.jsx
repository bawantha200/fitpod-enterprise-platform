/**
 * CafeCartPage.jsx  (View)
 * ------------------------------------------------------------------
 * "Your cart" and checkout in one page (Figma: "Cafe cart and order
 * summary"): change quantities, choose a pickup time and payment-method
 * context, then review the order. Payment is handled separately.
 * Covers Update Order Items, Calculate Order Total, Select Pickup Time
 * and Select Payment Method.
 * All logic is in useCafeCheckoutViewModel - this file only draws.
 * ------------------------------------------------------------------
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import BackLink from '../components/BackLink';
import ItemImage from '../components/ItemImage';
import PaymentMethodDialog from '../components/PaymentMethodDialog';
import PickupPickerDialog from '../components/PickupPickerDialog';
import QuantityStepper from '../components/QuantityStepper';
import useCafeCheckoutViewModel from '../../viewmodels/useCafeCheckoutViewModel';
import { CAFE_ORDER_PATHS } from '../../constants/cafeCustomerConfig';
import { MAX_NOTE_LENGTH, MAX_QUANTITY_PER_ITEM, PAYMENT_METHOD_LABELS } from '../../../../../shared/models/cafe/cafeOrder.js';
import { formatPickup } from '../../../../../shared/utils/cafeTime.js';
import { formatCurrency } from '../../../../../shared/utils/cafeFormatters.js';

export default function CafeCartPage() {
  const navigate = useNavigate();
  const vm = useCafeCheckoutViewModel();
  const { cart } = vm;
  const [pickupOpen, setPickupOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);

  // Checks the choices, then opens the order review page.
  const handleReview = () => {
    if (vm.prepareReview()) navigate(CAFE_ORDER_PATHS.pay);
  };

  const openPickup = () => {
    vm.refreshSlots();
    setPickupOpen(true);
  };

  if (cart.lines.length === 0) {
    return (
      <section className="mx-auto max-w-md py-16 text-center">
        <p className="text-5xl" aria-hidden="true">
          🛒
        </p>
        <h1 className="mt-3 text-lg font-bold">Your cart is empty</h1>
        <p className="mt-1 text-sm text-[#a0a0a0]">Add a fresh drink or bowl from the menu to get started.</p>
        <Link to={CAFE_ORDER_PATHS.menu} className="mt-6 inline-flex h-12 items-center rounded-xl bg-[#b6ff00] px-6 text-sm font-bold text-black">
          Browse the menu
        </Link>
      </section>
    );
  }

  return (
    <section>
      <BackLink to={CAFE_ORDER_PATHS.menu}>Back to menu</BackLink>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">A little refuel.</h1>
      <p className="mt-2 text-sm text-[#a0a0a0]">
        {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'} · Freshly prepared at FitPod Cafe
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_24rem]">
        {/* Cart items */}
        <div>
          <ul className="rounded-2xl border border-[#303030] bg-[#171717] px-4">
            {cart.lines.map((line, index) => (
              <li key={line.menuItemId} className={`flex gap-4 py-4 ${index > 0 ? 'border-t border-[#303030]' : ''}`}>
                <div className="w-20 shrink-0 overflow-hidden rounded-lg">
                  <ItemImage item={line} className="h-24" emojiClass="text-3xl" />
                </div>
                <div className="flex flex-1 flex-col justify-between">
                  <div>
                    <p className="text-[15px] font-bold">{line.name}</p>
                    <p className="mt-1 text-[11px] text-[#a0a0a0]">{formatCurrency(line.unitPrice)} each</p>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="-ml-2.5">
                      <QuantityStepper
                        min={0}
                        value={line.quantity}
                        max={MAX_QUANTITY_PER_ITEM}
                        label={line.name}
                        onDecrease={() => cart.changeQuantity(line.menuItemId, -1)}
                        onIncrease={() => cart.changeQuantity(line.menuItemId, 1)}
                      />
                    </div>
                    <p className="text-sm font-bold">{formatCurrency(line.unitPrice * line.quantity)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>

        </div>

        {/* Right: pickup, payment, total */}
        <div className="h-fit rounded-2xl border border-[#303030] bg-[#171717] p-5 lg:sticky lg:top-24">
          <button
            type="button"
            onClick={openPickup}
            aria-label={`Pickup time, ${vm.pickupAt ? formatPickup(vm.pickupAt, vm.now) : 'none available'}. Change`}
            className="flex w-full items-center justify-between py-2 text-sm disabled:cursor-default"
          >
            <span className="text-[#a0a0a0]">Pickup</span>
            <span className={`flex items-center font-semibold ${vm.pickupAt ? '' : 'text-[#ff6b6b]'}`}>
              {vm.pickupAt ? formatPickup(vm.pickupAt, vm.now) : 'Cafe is closed'}
              <ChevronRight size={16} aria-hidden="true" className="ml-1 text-[#a0a0a0]" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPaymentOpen(true)}
            aria-label={`Payment, ${PAYMENT_METHOD_LABELS[vm.paymentMethod]}. Change`}
            className="flex w-full items-center justify-between py-2 text-sm"
          >
            <span className="text-[#a0a0a0]">Payment</span>
            <span className="flex items-center font-semibold">
              {PAYMENT_METHOD_LABELS[vm.paymentMethod]}
              <ChevronRight size={16} aria-hidden="true" className="ml-1 text-[#a0a0a0]" />
            </span>
          </button>

          <div className="mt-2 flex items-center justify-between border-t border-[#303030] pt-4">
            <span className="text-sm font-bold">Total</span>
            <span className="text-[32px] font-extrabold leading-none text-[#b6ff00]">{formatCurrency(cart.total)}</span>
          </div>

          <label htmlFor="cafe-note" className="mt-5 block text-xs font-medium text-[#a0a0a0]">
            Note for the kitchen
          </label>
          <textarea
            id="cafe-note"
            rows={2}
            maxLength={MAX_NOTE_LENGTH}
            value={vm.note}
            onChange={(event) => vm.setNote(event.target.value)}
            placeholder="Add a note for the kitchen (optional)"
            className="mt-1 w-full rounded-xl border border-[#303030] bg-[#222222] px-4 py-3 text-sm text-white placeholder:text-[#a0a0a0] focus-visible:outline-2 focus-visible:outline-[#b6ff00]"
          />

          {vm.error !== '' && (
            <p role="alert" className="mt-4 text-sm text-[#ff6b6b]">
              {vm.error}
            </p>
          )}

          <button
            type="button"
            onClick={handleReview}
            disabled={!vm.canContinue}
            aria-label="Review order"
            className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#b6ff00] font-extrabold text-black transition hover:bg-[#c8ff3d] disabled:cursor-not-allowed disabled:bg-[#555555] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b6ff00]"
          >
            Review order
            <ArrowRight size={20} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
      </div>

      {pickupOpen && (
        <PickupPickerDialog
          slots={vm.slots}
          selectedIso={vm.pickupAt}
          onSelect={(iso) => {
            vm.choosePickup(iso);
            setPickupOpen(false);
          }}
          onClose={() => setPickupOpen(false)}
        />
      )}
      {paymentOpen && (
        <PaymentMethodDialog
          selected={vm.paymentMethod}
          onSelect={(method) => {
            vm.setPaymentMethod(method);
            setPaymentOpen(false);
          }}
          onClose={() => setPaymentOpen(false)}
        />
      )}
    </section>
  );
}
